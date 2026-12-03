"use client";
import type { Network } from "./zaddr";

const DEVICE_KEY = (n: Network) => `calledit:device-key:${n}`;

export function hasDeviceKey(network: Network) {
  try { return !!localStorage.getItem(DEVICE_KEY(network)); } catch { return false; }
}

export function getDeviceKey(network: Network): string | null {
  try { return localStorage.getItem(DEVICE_KEY(network)); } catch { return null; }
}

function generateDeviceKey(): string {
  const buf = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function fetchNetwork(): Promise<Network> {
  try {
    const { sb } = await import("./cloud");
    const c = sb();
    if (c) {
      const { data } = await c.from("app_settings").select("value").eq("key", "network").maybeSingle();
      if (data?.value === "testnet") return "testnet";
    }
  } catch {}
  return "mainnet";
}

/**
 * Auto-provision a wallet in the background after first sign-in.
 * Uses a device-generated key for encryption (not a user password).
 * The user can later "secure" it by setting their own password in Profile.
 */
export async function autoProvisionWallet(networkOverride?: Network) {
  const network = networkOverride ?? await fetchNetwork();

  const { walletExists } = await import("./in-app-wallet");
  if (walletExists(network)) return;

  const { getWalletBackup } = await import("./cloud");
  const existing = await getWalletBackup(network).catch(() => null);
  if (existing) return;

  const { newPhrase, openWallet, createAccount, addressOf, markWalletCreated } = await import("./in-app-wallet");
  const { encryptPhrase } = await import("./wallet-crypto");
  const { saveWalletBackup } = await import("./cloud");
  const { saveProfile, getState } = await import("./store");

  const deviceKey = generateDeviceKey();
  const phrase = newPhrase();

  const wallet = await openWallet(network);
  const acct = await createAccount(wallet, network, phrase, false);
  const addr = await addressOf(wallet, acct.id);

  const enc = await encryptPhrase(phrase, deviceKey);
  await saveWalletBackup(network, enc.ciphertext, enc.iv, enc.salt, enc.kdf);

  try { localStorage.setItem(DEVICE_KEY(network), deviceKey); } catch {}
  markWalletCreated(network);

  if (!getState().profile.address) {
    saveProfile({ address: addr });
  }
}
