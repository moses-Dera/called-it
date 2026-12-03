"use client";
import { useEffect, useSyncExternalStore } from "react";
import type { WalletClient } from "@zcashlabs/zcash.js";
import { addressOf, balanceOf, openWallet, walletExists, markWalletCreated, syncWallet, zecOf } from "./in-app-wallet";
import { detectPrizes } from "./wallet-prizes";
import { cloudRpc, type SponsorPrize } from "./cloud";
import type { Network } from "./zaddr";

export type WalletTx = {
  txid: string;
  delta: bigint;
  height: number | null;
  time: number | null;
};

type WalletState = {
  status: "idle" | "opening" | "syncing" | "ready" | "error";
  address: string | null;
  balance: { total: bigint; spendable: bigint } | null;
  history: WalletTx[];
  accountId: string | null;
  height: number | null;
  error: string | null;
  lastSync: number | null;
  missingAccount: boolean;
};

// Sync every 60s in the background on Vault (and every 30s while an incoming tx is confirming).
const SYNC_INTERVAL = 60_000;
const CONFIRMING_INTERVAL = 30_000;
const MOUNT_DELAY_MS = 400;
const RETRY_DELAYS = [15_000, 30_000, 60_000];
const initial: WalletState = { status: "idle", address: null, balance: null, history: [], accountId: null, height: null, error: null, lastSync: null, missingAccount: false };

let state: WalletState = initial;
let wallet: WalletClient | null = null;
let walletNet: Network | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let startTimer: ReturnType<typeof setTimeout> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let failCount = 0;
let syncing = false;
let autoSyncHolders = 0;
const listeners = new Set<() => void>();

function set(patch: Partial<WalletState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

async function requestPersistence() {
  try {
    if (navigator.storage?.persist) {
      const granted = await navigator.storage.persist();
      if (!granted) console.info("[wallet] Persistent storage not granted — data may be evicted after inactivity.");
    }
  } catch {}
}

async function readHistory(w: WalletClient, accountId: string): Promise<WalletTx[]> {
  try {
    const page = await w.getHistory({ accountId, limit: 15 } as never);
    return (page?.items ?? []).map((it) => ({
      txid: String(it.txid),
      delta: it.balanceDelta,
      height: it.minedHeight ?? null,
      time: it.blockTime ?? null,
    }));
  } catch {
    return state.history;
  }
}

async function ensureLocal(network: Network) {
  if (wallet && walletNet !== network) {
    wallet = null;
    walletNet = null;
    set({ address: null, balance: null, history: [], accountId: null, height: null, error: null, lastSync: null, missingAccount: false });
  }
  if (!wallet) {
    set({ status: state.address ? state.status : "opening", error: null, missingAccount: false });
    wallet = await openWallet(network);
    walletNet = network;
  }
  const [acct] = await wallet.accounts.list();
  if (!acct) {
    set({ status: "ready", accountId: null, address: null, balance: null, history: [], height: null, error: null, missingAccount: true });
    return null;
  }
  // Self-heal: if OPFS has the wallet but localStorage lost the flag, re-set it.
  if (!walletExists(network)) markWalletCreated(network);
  const addr = state.address ?? await addressOf(wallet, acct.id);
  const bal = await balanceOf(wallet, acct.id);
  const hist = await readHistory(wallet, acct.id);
  set({
    status: state.status === "opening" || state.status === "idle" ? "ready" : state.status,
    accountId: acct.id,
    address: addr,
    balance: bal,
    history: hist,
    missingAccount: false,
  });
  return acct;
}

/** Read address & balance from local OPFS storage with zero network/WASM block scanning. */
async function loadCached(network: Network) {
  if (syncing) return;
  try { await ensureLocal(network); }
  catch (e) {
    const msg = (e as Error).message ?? String(e);
    if (msg.includes("already in use")) {
      set({ status: "error", error: "Wallet open in another tab" });
    } else {
      set({ status: "error", error: msg });
    }
  }
}

async function doSync(network: Network) {
  if (syncing) return;
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
  syncing = true;
  try {
    const acct = await ensureLocal(network);
    if (!acct || !wallet) return;

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      set({ status: "error", error: "Offline" });
      return;
    }

    set({ status: "syncing", error: null });
    const s = await Promise.race([
      syncWallet(wallet, undefined, 2, 40_000) as Promise<{ scan?: { fullyScannedHeight?: number } }>,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Sync timed out")), 50_000)),
    ]);
    const h = s?.scan?.fullyScannedHeight ?? null;
    const freshAddr = await addressOf(wallet, acct.id);
    const freshBal = await balanceOf(wallet, acct.id);
    const freshHist = await readHistory(wallet, acct.id);
    failCount = 0;
    set({ status: "ready", address: freshAddr, balance: freshBal, history: freshHist, height: h, error: null, lastSync: Date.now(), missingAccount: false });
    if (freshBal && freshBal.total > freshBal.spendable && autoSyncHolders > 0) {
      retryTimer = setTimeout(() => { retryTimer = null; doSync(network); }, CONFIRMING_INTERVAL);
    }

    try {
      const prizes = await cloudRpc<SponsorPrize[]>("my_sponsor_prizes");
      if (prizes?.length) await detectPrizes(wallet, acct.id, prizes);
    } catch {}
  } catch (e) {
    failCount += 1;
    const msg = (e as Error).message ?? String(e);
    set({ status: "error", error: msg.includes("already in use") ? "Wallet open in another tab" : msg });
    if (msg.includes("already in use")) return; // don't retry — close the other tab first
    if (failCount <= RETRY_DELAYS.length && (typeof navigator === "undefined" || navigator.onLine)) {
      retryTimer = setTimeout(() => { retryTimer = null; doSync(network); }, RETRY_DELAYS[failCount - 1]);
    }
  } finally {
    syncing = false;
  }
}

function startBackground(network: Network) {
  autoSyncHolders += 1;
  if (timer || startTimer) return;
  const fresh = !!state.lastSync && Date.now() - state.lastSync < SYNC_INTERVAL;
  if (fresh) {
    loadCached(network);
  } else {
    loadCached(network);
    startTimer = setTimeout(() => { startTimer = null; doSync(network); }, MOUNT_DELAY_MS);
  }
  timer = setInterval(() => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    doSync(network);
  }, SYNC_INTERVAL);
}

function stopBackground() {
  autoSyncHolders = Math.max(0, autoSyncHolders - 1);
  if (autoSyncHolders > 0) return;
  if (startTimer) { clearTimeout(startTimer); startTimer = null; }
  if (timer) { clearInterval(timer); timer = null; }
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
}

/** True when this device has a wallet for this network. */
export function hasWallet(network: Network) { return walletExists(network); }

export function getWallet() { return wallet; }

/** Subscribe to wallet state. Pass autoSync=false on non-wallet screens so WASM sync only runs on Vault or on demand. */
export function useWalletSync(network: Network, enabled = true, autoSync = true) {
  useEffect(() => {
    if (!enabled || !hasWallet(network)) return;
    if (!autoSync) {
      loadCached(network);
      return;
    }
    requestPersistence();
    startBackground(network);
    const onVis = () => {
      if (document.visibilityState === "visible" && (!state.lastSync || Date.now() - state.lastSync > SYNC_INTERVAL)) doSync(network);
    };
    const onOnline = () => { failCount = 0; doSync(network); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("online", onOnline);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("online", onOnline);
      stopBackground();
    };
  }, [network, enabled, autoSync]);

  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => listeners.delete(l); },
    () => state,
    () => initial,
  );
}

export function triggerSync(network: Network) {
  if (startTimer) { clearTimeout(startTimer); startTimer = null; }
  failCount = 0;
  return doSync(network);
}

export { zecOf };
