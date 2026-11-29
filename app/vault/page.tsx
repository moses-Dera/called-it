"use client";
import Link from "next/link";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { BottomNav, Img, SealStatus } from "@/components/ui";
import { MODES } from "@/lib/data";
import { BackupNudge } from "@/components/account";
import { askConfirm } from "@/components/dialog";
import { openShare } from "@/components/share-sheet";
import { SponsorPrizes } from "@/components/sponsor-prizes";
import { WalletStatus } from "@/components/wallet-status";
import { WalletSetup } from "@/components/wallet-setup";
import { explorerTx } from "@/lib/explorer";
import { addressOf, createAccount, isPhrase, markWalletCreated, openWallet, savedPhrase, sendZec, zatsOf } from "@/lib/in-app-wallet";
import { decryptPhrase, encryptPhrase } from "@/lib/wallet-crypto";
import { unlockWalletPhrase } from "@/lib/wallet-unlock";
import { getWalletBackup, requestWithdrawal, saveWalletBackup, useCloud, useFixtures, useTipHistory, useNetwork, verifyWalletBackup } from "@/lib/cloud";
import { getWallet, hasWallet, triggerSync, useWalletSync, zecOf } from "@/lib/wallet-sync";
import { isShielded, saveProfile, short, totals, useStore, verifySeal, withdrawAll, type Seal } from "@/lib/store";
import { fixtureOf, settlePick } from "@/lib/data";

const MIN = 0.001;
const cover = (g: string) => MODES.find((m) => m.key === g)?.img ?? "cover_arena";

export default function Vault() {
  const s = useStore();
  const network = useNetwork();
  const fixtures = useFixtures();
  const t = totals(s);
  const [addr, setAddr] = useState(""), [msg, setMsg] = useState(""), [copied, setCopied] = useState(false);
  const [inspect, setInspect] = useState<Seal | null>(null), [showAllRewards, setShowAllRewards] = useState(false);
  const saved = s.profile.address;
  const [checks, setChecks] = useState<Record<string, string>>({});
  const signedIn = !!useCloud().session;
  const tips = useTipHistory();
  const hasInApp = signedIn && hasWallet(network);
  const ws = useWalletSync(network, hasInApp, true);
  const [showSetup, setShowSetup] = useState(false);
  const [showSend, setShowSend] = useState(false), [showReceive, setShowReceive] = useState(false), [qrUrl, setQrUrl] = useState("");
  const [sendTo, setSendTo] = useState(""), [sendAmt, setSendAmt] = useState(""), [sendMemo, setSendMemo] = useState("");
  const [sendStatus, setSendStatus] = useState(""), [sendTx, setSendTx] = useState(""), [sending, setSending] = useState(false);
  const [restoring, setRestoring] = useState(false), [restoreMsg, setRestoreMsg] = useState("");
  const [showSeedRestore, setShowSeedRestore] = useState(false);
  const [seedInput, setSeedInput] = useState(""), [seedPass, setSeedPass] = useState(""), [seedPass2, setSeedPass2] = useState("");
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoveryPass, setRecoveryPass] = useState("");
  const [recoveryUnlocking, setRecoveryUnlocking] = useState(false);
  const [recoveryWords, setRecoveryWords] = useState<string[] | null>(null);
  const [recoveryMsg, setRecoveryMsg] = useState("");
  const [recoveryRevealed, setRecoveryRevealed] = useState(false);
  const [recoveryCopied, setRecoveryCopied] = useState(false);

  async function restoreFromWords() {
    const clean = seedInput.trim().toLowerCase().replace(/\s+/g, " ");
    if (!isPhrase(clean)) return setRestoreMsg("Those 24 recovery words aren't valid.");
    if (seedPass.length < 8) return setRestoreMsg("Choose a password of at least 8 characters.");
    if (seedPass !== seedPass2) return setRestoreMsg("Passwords don't match.");
    if (signedIn) {
      const existing = await getWalletBackup(network).catch(() => null);
      if (existing) {
        const ok = await askConfirm({
          title: "Replace existing cloud backup?",
          body: `You already have a backed-up ${network} wallet on this account. Save your old 24 words first — replacing it means the old wallet cannot be restored from your account.`,
          confirmLabel: "Replace backup",
          danger: true,
        });
        if (!ok) return;
      }
    }
    setRestoring(true);
    setRestoreMsg("Restoring wallet from your 24 words…");
    try {
      const w = await openWallet(network);
      const acct = await createAccount(w, network, clean, false);
      const a = await addressOf(w, acct.id);
      if (signedIn) {
        const enc = await encryptPhrase(clean, seedPass);
        await saveWalletBackup(network, enc.ciphertext, enc.iv, enc.salt, enc.kdf);
        await verifyWalletBackup(network);
      }
      markWalletCreated(network);
      if (a && !saved) saveProfile({ address: a });
      setSeedInput(""); setSeedPass(""); setSeedPass2(""); setShowSeedRestore(false);
      await triggerSync(network);
      setRestoreMsg("Wallet restored from your 24 words.");
    } catch (e) {
      setRestoreMsg((e as Error).message ?? "Could not restore wallet from phrase.");
    } finally {
      setRestoring(false);
    }
  }

  function closeRecoveryModal() {
    setRecoveryOpen(false);
    setRecoveryPass("");
    setRecoveryWords(null);
    setRecoveryMsg("");
    setRecoveryRevealed(false);
    setRecoveryCopied(false);
    setRecoveryUnlocking(false);
  }

  function openRecoveryModal() {
    setRecoveryMsg("");
    setRecoveryPass("");
    setRecoveryRevealed(false);
    setRecoveryCopied(false);
    const plain = savedPhrase(network);
    if (plain) {
      setRecoveryWords(plain.trim().split(/\s+/));
    } else {
      setRecoveryWords(null);
    }
    setRecoveryOpen(true);
  }

  async function submitRecoveryUnlock(e: React.FormEvent) {
    e.preventDefault();
    if (!recoveryPass) return setRecoveryMsg("Enter your wallet password.");
    setRecoveryMsg("");
    setRecoveryUnlocking(true);
    try {
      const backup = await getWalletBackup(network);
      if (!backup) throw new Error(`No ${network} wallet backup found on your account.`);
      if (backup.network && backup.network !== network) {
        throw new Error(`Your saved wallet is on ${backup.network}, while the app is on ${network}.`);
      }
      const phrase = await decryptPhrase(
        { ciphertext: backup.ciphertext, iv: backup.iv, salt: backup.salt, kdf: "argon2id" },
        recoveryPass,
      ).catch(() => { throw new Error("Wrong wallet password. This is the password you chose when you created the wallet."); });
      setRecoveryPass("");
      setRecoveryWords(phrase.trim().split(/\s+/));
    } catch (err) {
      setRecoveryMsg((err as Error).message ?? "Could not unlock recovery words.");
    } finally {
      setRecoveryUnlocking(false);
    }
  }

  async function restoreWallet() {
    setRestoreMsg("");
    try {
      const phrase = await unlockWalletPhrase(network, "restore your wallet on this device");
      if (!phrase) return;
      setRestoring(true);
      setRestoreMsg("Restoring your keys and syncing…");
      const w = await openWallet(network);
      const acct = await createAccount(w, network, phrase, false);
      const a = await addressOf(w, acct.id);
      markWalletCreated(network);
      if (a && !saved) saveProfile({ address: a });
      await triggerSync(network);
      setRestoreMsg("Wallet restored.");
    } catch (e) {
      setRestoreMsg((e as Error).message ?? "Could not restore wallet.");
    } finally {
      setRestoring(false);
    }
  }

  async function sendFromWallet() {
    const to = sendTo.trim();
    const amt = Number(sendAmt);
    const unit = network === "testnet" ? "TAZ" : "ZEC";
    if (!isShielded(to, network)) {
      return setSendStatus(network === "testnet" ? "Enter a valid testnet shielded address (utest1… or ztestsapling1…)." : "Enter a valid shielded Zcash address (u1… or zs1…).");
    }
    if (!Number.isFinite(amt) || amt <= 0) return setSendStatus("Enter an amount greater than 0.");
    const spendable = ws.balance?.spendable ?? BigInt(0);
    if (zatsOf(amt) >= spendable) return setSendStatus(`Not enough spendable ${unit} (remember a small network fee applies).`);
    const ok = await askConfirm({ title: `Send ${amt} ${unit}?`, body: `To ${short(to)} from your Called It wallet.`, confirmLabel: "Continue" });
    if (!ok) return;
    setSending(true); setSendTx(""); setSendStatus("Waiting for passphrase…");
    try {
      const phrase = await unlockWalletPhrase(network, `send ${amt} ${unit}`);
      if (!phrase) { setSendStatus(""); setSending(false); return; }
      const w = getWallet() ?? await openWallet(network);
      const [acct] = await w.accounts.list();
      if (!acct) throw new Error("No wallet account found on this device.");
      const txid = await sendZec(w, acct.id, phrase, to, zatsOf(amt), sendMemo.trim() || undefined, setSendStatus);
      setSendTx(txid);
      setSendStatus("Sent.");
      setSendAmt(""); setSendMemo("");
      triggerSync(network);
    } catch (e) {
      setSendStatus((e as Error).message ?? "Send failed.");
    } finally {
      setSending(false);
    }
  }

  // Auto-save wallet address to profile when in-app wallet is ready but no address saved
  useEffect(() => {
    if (hasInApp && ws.address && !saved) {
      saveProfile({ address: ws.address });
    }
  }, [hasInApp, ws.address, saved]);

  async function withdraw() {
    // Save the wallet first, so it is remembered even when there is nothing to withdraw yet.
    const to = saved || addr.trim();
    if (!to) return setMsg("Add your shielded wallet address first.");
    if (!isShielded(to, network)) return setMsg(network === "testnet" ? "That isn't a complete testnet shielded address (utest1… or ztestsapling1…). Copy it again from your wallet." : "That isn't a complete shielded address. Copy it again from your wallet: it starts with u1 or zs1.");
    const justSaved = !saved;
    if (justSaved) saveProfile({ address: to });
    if (!signedIn) return setMsg(`${justSaved ? "Wallet saved. " : ""}Sign in to request a payout. Prizes come only from ranked (server-checked) points.`);
    setMsg("Requesting…");
    try {
      const r = await requestWithdrawal(to);
      if (r.status === "too_small") return setMsg(`${justSaved ? "Wallet saved. " : ""}You need at least ${MIN} ZEC of ranked winnings to withdraw. You have ${(r.available ?? 0).toFixed(4)}.`);
      withdrawAll();
      setMsg(`Payout of ${Number(r.amount).toFixed(4)} testnet ZEC requested. It is sent from the prize wallet to ${short(to)}.`);
    } catch (e) { setMsg(e instanceof Error ? e.message : "Request failed"); }
  }
  async function verify(x: Seal) {
    if (!x.move) return setChecks((p) => ({ ...p, [x.id]: "Sealed on another device. Unlock your move backup in Profile to check it here." }));
    const c = await verifySeal(x);
    setChecks((p) => ({ ...p, [x.id]: `${c.hashOk ? "✓ Seal matches your call" : "✗ Seal mismatch"} · ${c.anchored ? "✓ Stamped and locked" : "Stamp pending"}` }));
  }
  return (
    <main className="screen wide hub vault">
      <div className="vault-title" style={{ padding: "16px 18px 10px", display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
          <h1 className="display page-h1" style={{ margin: 0, fontSize: 34 }}>Vault</h1>
          <WalletStatus />
        </div>
        <BackupNudge what="winnings and proofs" />
      </div>

      <div className="vault-left">
        {/* In-app wallet */}
        {signedIn && !hasInApp && !showSetup && (
          <section style={{ padding: 18, borderRadius: 24, background: "var(--paper)", color: "#111", border: "3px solid #111", boxShadow: "5px 5px 0 var(--text)", display: "flex", flexDirection: "column", gap: 10 }}>
            <span className="eyebrow" style={{ color: "#5b6b12" }}>Called It wallet</span>
            <span style={{ fontSize: 13, fontWeight: 600 }}>Get a shielded wallet built into the app. Prizes arrive here automatically.</span>
            <button className="btn" style={{ background: "var(--lime)", color: "#111", border: "2px solid #111" }} onClick={() => setShowSetup(true)}>Set up wallet</button>
            <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
              <button type="button" disabled={restoring} onClick={restoreWallet} style={{ background: "none", border: 0, padding: 0, fontSize: 12, fontWeight: 800, color: "#4a4436", textDecoration: "underline", cursor: "pointer" }}>
                {restoring ? "Restoring…" : "Restore from cloud backup"}
              </button>
              <button type="button" disabled={restoring} onClick={() => { setShowSeedRestore((v) => !v); setRestoreMsg(""); }} style={{ background: "none", border: 0, padding: 0, fontSize: 12, fontWeight: 800, color: "#4a4436", textDecoration: "underline", cursor: "pointer" }}>
                Restore using 24 words
              </button>
            </div>
            {showSeedRestore && (
              <div style={{ display: "flex", flexDirection: "column", gap: 8, background: "#fff", border: "2px solid #111", borderRadius: 14, padding: 12 }}>
                <span style={{ fontSize: 12, fontWeight: 800 }}>RESTORE FROM 24 RECOVERY WORDS</span>
                <textarea rows={3} value={seedInput} onChange={(e) => setSeedInput(e.target.value)} placeholder="Enter your 24 words separated by spaces…" autoComplete="off" spellCheck={false} className="mono" style={{ borderRadius: 10, border: "2px solid #111", padding: 8, fontSize: 12, width: "100%", color: "#111", background: "var(--paper)" }} />
                <input type="password" value={seedPass} onChange={(e) => setSeedPass(e.target.value)} placeholder="New password (8+ characters)" autoComplete="new-password" style={{ height: 40, borderRadius: 10, border: "2px solid #111", padding: "0 10px", fontSize: 13, color: "#111", background: "#fff" }} />
                <input type="password" value={seedPass2} onChange={(e) => setSeedPass2(e.target.value)} placeholder="Confirm password" autoComplete="new-password" style={{ height: 40, borderRadius: 10, border: "2px solid #111", padding: "0 10px", fontSize: 13, color: "#111", background: "#fff" }} />
                <button type="button" disabled={restoring} onClick={restoreFromWords} className="btn" style={{ background: "#111", color: "var(--lime)", border: 0, minHeight: 40 }}>
                  {restoring ? "Restoring…" : "Import 24 words"}
                </button>
              </div>
            )}
            {restoreMsg && <span style={{ fontSize: 12, fontWeight: 700, color: "#9a2d1d" }}>{restoreMsg}</span>}
          </section>
        )}
        {showSetup && !hasInApp && (
          <section style={{ padding: 18, borderRadius: 24, background: "var(--paper)", color: "#111", border: "3px solid #111" }}>
            <WalletSetup network={network} onDone={(a) => { setShowSetup(false); if (a && !saved) saveProfile({ address: a }); }} />
          </section>
        )}
        {hasInApp && (
          <section style={{ padding: 18, borderRadius: 24, background: "var(--paper)", color: "#111", border: "3px solid #111", boxShadow: "5px 5px 0 var(--lime)", display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <span className="eyebrow" style={{ color: "#5b6b12" }}>Called It wallet · shielded</span>
              {network === "testnet" && <span className="chip" style={{ background: "var(--amber)", color: "#111", border: 0 }}>TESTNET</span>}
            </div>
            <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
              <span className="display" style={{ fontSize: 42 }}>{ws.balance ? zecOf(ws.balance.spendable) : "…"}</span>
              <b style={{ fontSize: 16 }}>{network === "testnet" ? "TAZ" : "ZEC"}</b>
            </div>
            {ws.balance && ws.balance.total > ws.balance.spendable && (
              <div style={{ fontSize: 12, fontWeight: 700, color: "#5b6b12" }}>
                +{zecOf(ws.balance.total - ws.balance.spendable)} {network === "testnet" ? "TAZ" : "ZEC"} incoming · confirming (needs 3 blocks)
              </div>
            )}
            {!ws.missingAccount && ws.address && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <button type="button" className="btn" onClick={() => {
                  const next = !showReceive;
                  setShowReceive(next);
                  setShowSend(false);
                  if (next && ws.address && !qrUrl) QRCode.toDataURL(ws.address, { margin: 1, width: 200 }).then(setQrUrl).catch(() => {});
                }} style={{ minHeight: 42, background: showReceive ? "#111" : "#fff", color: showReceive ? "var(--lime)" : "#111", border: "2px solid #111", fontSize: 13 }}>
                  ↓ Deposit / Receive
                </button>
                <button type="button" className="btn" onClick={() => { setShowSend((v) => !v); setShowReceive(false); setSendStatus(""); }} style={{ minHeight: 42, background: showSend ? "#111" : "var(--lime)", color: showSend ? "var(--lime)" : "#111", border: "2px solid #111", fontSize: 13 }}>
                  ↑ Send out
                </button>
              </div>
            )}
            {ws.missingAccount ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <span style={{ fontSize: 13, color: "#4a4436", lineHeight: 1.45 }}>Wallet keys are missing from this browser&apos;s local storage. Restore from your encrypted backup or check again.</span>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button type="button" disabled={restoring} className="btn" style={{ background: "var(--lime)", color: "#111", border: "2px solid #111", flex: 1 }} onClick={restoreWallet}>{restoring ? "Restoring…" : "Restore wallet"}</button>
                  <button type="button" className="btn" style={{ background: "#111", color: "var(--lime)", border: 0 }} onClick={() => triggerSync(network)}>Check again</button>
                </div>
                {restoreMsg && <span style={{ fontSize: 12, fontWeight: 700, color: "#4a4436" }}>{restoreMsg}</span>}
              </div>
            ) : ws.address ? (
              showReceive ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 8, background: "#fff", border: "2px solid #111", borderRadius: 16, padding: 12 }}>
                  <span style={{ fontSize: 12, fontWeight: 800 }}>DEPOSIT SHIELDED {network === "testnet" ? "TAZ" : "ZEC"} FROM ANY WALLET</span>
                  {qrUrl && <img src={qrUrl} alt="Receive address QR" width={160} height={160} style={{ alignSelf: "center", borderRadius: 10, border: "2px solid #111" }} />}
                  <button type="button" onClick={() => { navigator.clipboard?.writeText(ws.address!); setCopied(true); setTimeout(() => setCopied(false), 2000); }} style={{ background: "var(--paper)", color: "#111", border: "2px solid #111", borderRadius: 12, padding: "8px 10px", fontSize: 12, textAlign: "left", overflowWrap: "anywhere", cursor: "pointer" }} className="mono">{ws.address}</button>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <span style={{ fontSize: 11, color: "#4a4436" }}>{copied ? "Copied ✓" : "Send from Zashi, Zingo, or an exchange."}</span>
                    <button type="button" onClick={() => { navigator.clipboard?.writeText(ws.address!); setCopied(true); setTimeout(() => setCopied(false), 2000); }} className="btn" style={{ width: "auto", minHeight: 34, padding: "0 12px", background: "var(--lime)", color: "#111", border: "2px solid #111", fontSize: 12 }}>{copied ? "Copied" : "Copy address"}</button>
                  </div>
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <span style={{ fontSize: 11, fontWeight: 800 }}>RECEIVE ADDRESS</span>
                  <button type="button" onClick={() => { navigator.clipboard?.writeText(ws.address!); setCopied(true); setTimeout(() => setCopied(false), 2000); }} style={{ background: "#fff", color: "#111", border: "2px solid #111", borderRadius: 12, padding: "8px 10px", fontSize: 12, textAlign: "left", overflowWrap: "anywhere", cursor: "pointer" }} className="mono">{ws.address}</button>
                  <span style={{ fontSize: 11, color: "#4a4436" }}>{copied ? "Copied to clipboard" : "Tap to copy · or tap Deposit / Receive for QR"}</span>
                </div>
              )
            ) : (
              <div style={{ fontSize: 13, color: "#4a4436", lineHeight: 1.45 }}>
                {ws.status === "error"
                  ? ws.error?.includes("already in use")
                    ? "Wallet storage is already in use — close any other tabs running Called It, then tap Sync."
                    : `Could not reach sync server (${ws.error || "offline"}).`
                  : "Opening your local shielded wallet…"}
              </div>
            )}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: "#4a4436" }}>
                {ws.status === "syncing" ? "Updating balance…"
                  : ws.status === "error" ? (
                    <>
                      Connection paused ·{" "}
                      <button type="button" onClick={() => triggerSync(network)} style={{ background: "none", border: 0, padding: 0, fontSize: 12, fontWeight: 800, textDecoration: "underline", color: "#111", cursor: "pointer" }}>
                        Retry
                      </button>
                    </>
                  ) : null}
              </span>
              {!ws.missingAccount && (
                <button type="button" onClick={openRecoveryModal} style={{ background: "none", border: 0, padding: 0, fontSize: 12, fontWeight: 800, textDecoration: "underline", color: "#4a4436", cursor: "pointer" }}>
                  View 24 recovery words
                </button>
              )}
            </div>
            {showSend && !ws.missingAccount && (
              <div style={{ display: "flex", flexDirection: "column", gap: 8, borderTop: "2px dashed #c9bfa6", paddingTop: 10 }}>
                <span style={{ fontSize: 12, fontWeight: 800 }}>SEND TO ANY EXTERNAL SHIELDED WALLET</span>
                <input value={sendTo} onChange={(e) => setSendTo(e.target.value)} placeholder={network === "testnet" ? "Recipient utest1… address" : "Recipient Zashi / Zingo u1… address"} autoComplete="off" spellCheck={false} className="mono" style={{ height: 42, borderRadius: 12, border: "2px solid #111", background: "#fff", color: "#111", padding: "0 10px", fontSize: 12 }} />
                <div style={{ display: "flex", gap: 8 }}>
                  <input value={sendAmt} onChange={(e) => setSendAmt(e.target.value)} placeholder={`Amount (${network === "testnet" ? "TAZ" : "ZEC"})`} inputMode="decimal" style={{ flex: 1, height: 42, borderRadius: 12, border: "2px solid #111", background: "#fff", color: "#111", padding: "0 10px", fontSize: 14, fontWeight: 700, minWidth: 0 }} />
                  <input value={sendMemo} onChange={(e) => setSendMemo(e.target.value)} placeholder="Memo (optional)" maxLength={200} style={{ flex: 1.4, height: 42, borderRadius: 12, border: "2px solid #111", background: "#fff", color: "#111", padding: "0 10px", fontSize: 13, minWidth: 0 }} />
                </div>
                <button type="button" disabled={sending} onClick={sendFromWallet} className="btn" style={{ background: "#111", color: "var(--lime)", border: 0, minHeight: 42 }}>
                  {sending ? "Sending…" : "Send shielded ZEC"}
                </button>
                {sendStatus && <span style={{ fontSize: 12, fontWeight: 700, color: sendTx ? "#3d6b00" : "#4a4436" }}>{sendStatus}</span>}
                {sendTx && <a href={explorerTx(sendTx, network)} target="_blank" rel="noopener noreferrer" className="mono" style={{ fontSize: 11, color: "#111", textDecoration: "underline", overflowWrap: "anywhere" }}>View transaction {sendTx.slice(0, 18)}… ↗</a>}
              </div>
            )}
            {ws.history.length > 0 && !ws.missingAccount && (
              <div style={{ display: "flex", flexDirection: "column", gap: 6, borderTop: "2px dashed #c9bfa6", paddingTop: 10 }}>
                <span style={{ fontSize: 11, fontWeight: 800, color: "#4a4436" }}>RECENT ACTIVITY</span>
                <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 160, overflowY: "auto", paddingRight: 4 }}>
                  {ws.history.map((tx) => {
                    const incoming = tx.delta >= BigInt(0);
                    const amt = zecOf(incoming ? tx.delta : -tx.delta);
                    const unit = network === "testnet" ? "TAZ" : "ZEC";
                    const confs = tx.height && ws.height ? Math.max(0, ws.height - tx.height + 1) : null;
                    const statusText = tx.height == null ? "Pending" : confs !== null && confs < 3 ? `Confirming (${confs}/3)` : "Confirmed";
                    return (
                      <a key={tx.txid} href={explorerTx(tx.txid, network)} target="_blank" rel="noopener noreferrer" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, fontSize: 12, color: "#111", textDecoration: "none", borderBottom: "1px solid #e3dac3", paddingBottom: 5 }}>
                        <span style={{ fontWeight: 700 }}>
                          {incoming ? "↓ Received" : "↑ Sent"} · <span style={{ fontWeight: 500, color: "#4a4436" }}>{statusText}</span>
                        </span>
                        <b style={{ color: incoming ? "#3d6b00" : "#111", whiteSpace: "nowrap" }}>
                          {incoming ? "+" : "−"}{amt} {unit}
                        </b>
                      </a>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        )}

        {!hasInApp && (t.available <= 0 ? (
        <section className="vault-bal" style={{ borderRadius: 24, background: "var(--amber)", color: "#111", border: "3px solid #111", boxShadow: "5px 5px 0 var(--text)", padding: 18, display: "flex", flexDirection: "column", gap: 10 }}>
          <span className="eyebrow">Your wallet</span>
          <span style={{ fontSize: 13, fontWeight: 700, lineHeight: 1.5 }}>Contest prizes are paid straight to this shielded address by whoever runs the contest.</span>
          {saved ? (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, background: "var(--paper)", border: "2px solid #111", borderRadius: 14, padding: "8px 12px" }}>
              <div className="mono" style={{ fontSize: 13 }}>{short(saved)}</div>
              <Link href="/profile" style={{ fontSize: 13, fontWeight: 800, textDecoration: "underline", minHeight: 44, display: "flex", alignItems: "center" }}>Change</Link>
            </div>
          ) : (
            <Link href="/profile" className="btn" style={{ background: "#111", color: "var(--amber)", border: 0 }}>Add your wallet address</Link>
          )}
        </section>
        ) : (
        <section className="vault-bal" style={{ borderRadius: 24, background: "var(--amber)", color: "#111", border: "3px solid #111", boxShadow: "5px 5px 0 var(--text)", padding: 18, display: "flex", flexDirection: "column", gap: 10 }}>
          <span className="eyebrow">Prize balance</span>
          <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}><span className="display" style={{ fontSize: 44 }}>{t.available.toFixed(4)}</span><b style={{ fontSize: 18 }}>ZEC</b></div>
          <div style={{ fontSize: 12, fontWeight: 700 }}>{t.ranked} ranked · {t.points - t.ranked} practice points</div>
          {saved ? (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, background: "var(--paper)", border: "2px solid #111", borderRadius: 14, padding: "8px 12px" }}>
              <div><div style={{ fontSize: 11, fontWeight: 800 }}>SAVED WALLET</div><div className="mono" style={{ fontSize: 13 }}>{short(saved)}</div></div>
              <Link href="/profile" style={{ fontSize: 13, fontWeight: 800, textDecoration: "underline", minHeight: 44, display: "flex", alignItems: "center" }}>Change</Link>
            </div>
          ) : (
            <>
              <label htmlFor="addr" style={{ fontSize: 12, fontWeight: 800 }}>Your Zcash wallet address. Saved for next time.</label>
              <input id="addr" value={addr} onChange={(e) => setAddr(e.target.value)} placeholder="Paste your address" autoComplete="off" spellCheck={false} className="mono" style={{ height: 46, borderRadius: 14, border: "2px solid #111", background: "var(--paper)", color: "#111", padding: "0 12px", fontSize: 13 }} />
            </>
          )}
          <button className="btn" style={{ background: "#111", color: "var(--amber)", border: 0, fontSize: 16 }} onClick={withdraw}>{saved ? "Withdraw privately" : "Save wallet and withdraw"}</button>
          {msg && <div role="status" style={{ fontSize: 12, fontWeight: 700 }}>{msg}</div>}
        </section>
        ))}

        <SponsorPrizes />

        <section className="vault-rewards" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
            <h2 className="display" style={{ margin: 0, fontSize: 22 }}>Rewards</h2>
            {s.ledger.length > 5 && (
              <button type="button" onClick={() => setShowAllRewards(true)} style={{ background: "none", border: 0, padding: 0, fontSize: 12, fontWeight: 800, color: "var(--lime)", textDecoration: "underline", cursor: "pointer" }}>
                See all ({s.ledger.length})
              </button>
            )}
          </div>
          {s.ledger.length === 0 && <div style={{ fontSize: 13, color: "var(--muted)" }}>Win a game and your reward lands here.</div>}
          {s.ledger.slice(0, 5).map((r) => (
            <div key={r.id} style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 13, borderBottom: "1px solid var(--line)", paddingBottom: 6 }}>
              <span style={{ fontWeight: 600 }}>{r.label}</span><b style={{ color: "var(--lime)", whiteSpace: "nowrap" }}>+{r.points} pts · {r.zec.toFixed(4)}</b>
            </div>
          ))}
        </section>

        {tips && tips.length > 0 && (
          <section className="vault-tips" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <h2 className="display" style={{ margin: 0, fontSize: 22 }}>Tips</h2>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 220, overflowY: "auto", paddingRight: 4 }}>
              {tips.slice(0, 10).map((t) => (
                <div key={t.id} style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 13, borderBottom: "1px solid var(--line)", paddingBottom: 6 }}>
                  <span style={{ fontWeight: 600 }}>{t.direction === "sent" ? `To ${t.other_name}` : `From ${t.other_name}`}{t.message ? ` — "${t.message}"` : ""}</span>
                  <b style={{ color: t.direction === "sent" ? "var(--amber)" : "var(--lime)", whiteSpace: "nowrap" }}>{t.direction === "sent" ? "−" : "+"}{Number(t.amount).toFixed(4)}</b>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      <section className="vault-proofs">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexShrink: 0 }}>
          <h2 className="display" style={{ margin: 0, fontSize: 22 }}>My proofs ({s.seals.length})</h2>
          <span style={{ fontSize: 12, color: "var(--muted)" }}>Tap to inspect</span>
        </div>
        {s.seals.length === 0 && <div style={{ fontSize: 13, color: "var(--muted)" }}>Every seal you make shows up here with its proof.</div>}
        <div className="vault-proofs-list">
          {s.seals.map((x) => (
            <button key={x.id} type="button" onClick={() => setInspect(x)} className="paper" style={{ borderWidth: 2, borderRadius: 18, padding: "10px 12px", display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", color: "#111", minHeight: 58, cursor: "pointer", flexShrink: 0 }}>
              <Img n={cover(x.game)} size={36} style={{ borderRadius: 10, border: "2px solid #111", flexShrink: 0 }} />
              <b style={{ flex: 1, fontSize: 14, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{x.label}</b>
              <SealStatus seal={x} />
            </button>
          ))}
        </div>
      </section>

      {inspect && (
        <div role="dialog" aria-modal="true" aria-label="Proof details" onClick={() => setInspect(null)} className="guide" style={{ position: "fixed", inset: 0, zIndex: 60, background: "rgba(5,7,10,.72)", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
          <div className="sheet paper" onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 460, borderRadius: "28px 28px 0 0", padding: "22px 20px 28px", display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <Img n={cover(inspect.game)} size={40} style={{ borderRadius: 12, border: "2px solid #111" }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <span className="eyebrow" style={{ color: "#6b6455" }}>Sealed proof</span>
                <div className="display" style={{ fontSize: 20 }}>{inspect.label}</div>
              </div>
              <SealStatus seal={inspect} />
            </div>
            <div className="mono" style={{ fontSize: 12, color: "#4a4436", lineHeight: 1.75, background: "#fff", border: "2px solid #111", borderRadius: 14, padding: 12, overflowWrap: "anywhere" }}>
              Sealed: {new Date(inspect.sealedAt).toISOString().slice(0, 19).replace("T", " ")} UTC<br />
              Fingerprint: {inspect.commitment}
              {inspect.root && <><br />Batch root: {inspect.root} · {inspect.proof?.length ?? 0} steps<br />Bitcoin block: {inspect.height?.toLocaleString() ?? "pending"}{inspect.txid ? <> · tx {short(inspect.txid)}</> : null}</>}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" onClick={() => verify(inspect)} className="btn" style={{ flex: 1, background: "var(--lime)", color: "#111", border: "2px solid #111" }}>Verify now</button>
              {inspect.game === "classic" && inspect.move && (
                <button type="button" onClick={() => {
                  const fx = fixtureOf(inspect.round, fixtures);
                  const [hStr, aStr] = inspect.move.split("|")[0].split("-");
                  const settled = fx.homeGoals != null && fx.awayGoals != null ? settlePick(inspect.move.split("|")[0], fx.homeGoals, fx.awayGoals) : null;
                  const resultType = settled?.exact ? "exact" : settled?.won ? "correct" : settled ? "wrong" : "";
                  const hrs = Math.max(1, Math.round((Date.parse(fx.kickoff) - inspect.sealedAt) / 3_600_000));
                  const lead = Number.isFinite(hrs) && hrs > 0 ? `${hrs}h before kickoff` : "before kickoff";
                  const is2x = inspect.move.split("|").includes("2X");
                  const qs = new URLSearchParams({
                    home: fx.home, away: fx.away, h: hStr || "", a: aStr || "", lead,
                    ...(resultType ? { result: resultType } : {}),
                    ...(is2x ? { banker: "1" } : {}),
                    ...(inspect.height ? { block: String(inspect.height) } : {}),
                  });
                  openShare({
                    title: "Share \"Told You So\" proof card",
                    text: resultType === "exact"
                      ? `Told you so! I called ${fx.home} ${hStr}–${aStr} ${fx.away} EXACTLY (${lead}) on Called It 🎯 Timestamped on Bitcoin.`
                      : `My sealed prediction for ${fx.home} vs ${fx.away} (${hStr}–${aStr}, locked ${lead}) on Called It.`,
                    url: `${location.origin}/share?${qs}`,
                  });
                }} className="btn" style={{ flex: 1, background: "var(--amber)", color: "#111", border: "2px solid #111" }}>
                  🔥 Share proof
                </button>
              )}
              <button type="button" onClick={() => setInspect(null)} className="btn" style={{ background: "#111", color: "var(--paper)", border: 0, width: "auto", padding: "0 18px" }}>Close</button>
            </div>
            {checks[inspect.id] && <div style={{ fontSize: 13, fontWeight: 700, color: "#111" }}>{checks[inspect.id]}</div>}
          </div>
        </div>
      )}

      {showAllRewards && (
        <div role="dialog" aria-modal="true" aria-label="All rewards" onClick={() => setShowAllRewards(false)} className="guide" style={{ position: "fixed", inset: 0, zIndex: 60, background: "rgba(5,7,10,.72)", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
          <div className="sheet paper" onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 460, maxHeight: "80dvh", borderRadius: "28px 28px 0 0", padding: "22px 20px 24px", display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span className="display" style={{ fontSize: 24 }}>All rewards ({s.ledger.length})</span>
              <button type="button" onClick={() => setShowAllRewards(false)} className="btn" style={{ width: "auto", minHeight: 36, padding: "0 14px", background: "#111", color: "var(--paper)", border: 0 }}>Close</button>
            </div>
            <div style={{ overflowY: "auto", display: "flex", flexDirection: "column", gap: 8, paddingRight: 4 }}>
              {s.ledger.map((r) => (
                <div key={r.id} style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 13, borderBottom: "1px dashed #c9bfa6", paddingBottom: 6 }}>
                  <span style={{ fontWeight: 600 }}>{r.label}</span>
                  <b style={{ color: "#3d6b00", whiteSpace: "nowrap" }}>+{r.points} pts · {r.zec.toFixed(4)}</b>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      {recoveryOpen && (
        <div role="dialog" aria-modal="true" aria-label="24 recovery words" onClick={closeRecoveryModal} className="guide" style={{ position: "fixed", inset: 0, zIndex: 60, background: "rgba(5,7,10,.78)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div className="sheet paper" onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 460, borderRadius: 26, padding: "22px 20px", display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <span className="display" style={{ fontSize: 22 }}>{recoveryWords ? "24 recovery words" : "Unlock your wallet"}</span>
              <span className="chip" style={{ background: network === "testnet" ? "var(--amber)" : "var(--lime)", color: "#111", border: "2px solid #111" }}>{network.toUpperCase()}</span>
            </div>
            {!recoveryWords ? (
              <form onSubmit={submitRecoveryUnlock} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "#4a4436" }}>
                  Enter your wallet password to view your 24 recovery words.
                </p>
                <input
                  type="password"
                  autoFocus
                  autoComplete="current-password"
                  value={recoveryPass}
                  onChange={(e) => setRecoveryPass(e.target.value)}
                  placeholder="Wallet password"
                  aria-label="Wallet password"
                  style={{ height: 46, borderRadius: 12, border: "2px solid #111", background: "#fff", color: "#111", padding: "0 12px", fontSize: 15 }}
                />
                {recoveryMsg && <span style={{ fontSize: 12, fontWeight: 700, color: "#9a2d1d" }}>{recoveryMsg}</span>}
                <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                  <button type="button" onClick={closeRecoveryModal} className="btn btn-paper" style={{ width: "auto", padding: "0 18px" }}>Cancel</button>
                  <button type="submit" disabled={recoveryUnlocking} className="btn" style={{ width: "auto", padding: "0 18px", border: 0, background: "#111", color: "var(--lime)" }}>
                    {recoveryUnlocking ? "Unlocking…" : "Unlock"}
                  </button>
                </div>
              </form>
            ) : (
              <>
                <div style={{ background: "rgba(154,45,29,.1)", border: "2px solid #9a2d1d", borderRadius: 12, padding: "8px 12px", fontSize: 12, fontWeight: 700, color: "#9a2d1d", lineHeight: 1.45 }}>
                  Anyone with these 24 words controls your funds. Never screenshot, share, or paste them into another site. Write them on paper.
                </div>
                <div style={{ position: "relative" }}>
                  <div style={{
                    background: "#fff", border: "2px solid #111", borderRadius: 14, padding: 12,
                    display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "6px 10px",
                    filter: recoveryRevealed ? "none" : "blur(6px)",
                    userSelect: recoveryRevealed ? "text" : "none",
                    transition: "filter 0.3s ease",
                  }}>
                    {recoveryWords.map((w, i) => (
                      <span key={i} className="mono" style={{ fontSize: 12, fontWeight: 700, color: "#111" }}>
                        <b style={{ color: "#6b6455", fontWeight: 600 }}>{i + 1}.</b> {w}
                      </span>
                    ))}
                  </div>
                  {!recoveryRevealed && (
                    <button type="button" onClick={() => setRecoveryRevealed(true)} style={{
                      position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center",
                      background: "rgba(255,255,255,0.3)", border: 0, borderRadius: 14, cursor: "pointer",
                      fontSize: 15, fontWeight: 800, color: "#111", gap: 6,
                    }}>
                      👁 Reveal words
                    </button>
                  )}
                </div>
                {recoveryRevealed && (
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                    <button type="button" onClick={() => setRecoveryRevealed(false)} className="btn" style={{ background: "transparent", border: "2px solid #9e9682", color: "#4a4436", fontSize: 13 }}>
                      🙈 Blur words
                    </button>
                    <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(recoveryWords.join(" ")); setRecoveryCopied(true); setTimeout(() => setRecoveryCopied(false), 2500); } catch {} }} className="btn" style={{ background: "transparent", border: "2px solid #9e9682", color: "#4a4436", fontSize: 13 }}>
                      {recoveryCopied ? "✓ Copied" : "📋 Copy 24 words"}
                    </button>
                  </div>
                )}
                <button type="button" onClick={closeRecoveryModal} className="btn" style={{ background: "#111", color: "var(--lime)", border: 0 }}>
                  Done
                </button>
              </>
            )}
          </div>
        </div>
      )}
      <BottomNav active="/vault" />
    </main>
  );
}
