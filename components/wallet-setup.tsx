"use client";
import { useEffect, useState } from "react";
import { newPhrase, openWallet, createAccount, addressOf, markWalletCreated } from "@/lib/in-app-wallet";
import { encryptPhrase, decryptPhrase, quizIndices } from "@/lib/wallet-crypto";
import { getWalletBackup, saveWalletBackup, verifyWalletBackup } from "@/lib/cloud";
import { askConfirm } from "@/components/dialog";
import type { Network } from "@/lib/zaddr";

type Step = "choose" | "passphrase" | "creating" | "show-phrase" | "quiz" | "done" | "restore" | "restoring";

export function WalletSetup({ network, onDone }: { network: Network; onDone: (address: string) => void }) {
  const [step, setStep] = useState<Step>("choose");
  const [pass, setPass] = useState(""), [pass2, setPass2] = useState("");
  const [phrase, setPhrase] = useState("");
  const [error, setError] = useState("");
  const [quizIdx, setQuizIdx] = useState<number[]>([]);
  const [answers, setAnswers] = useState<string[]>([]);
  const [revealed, setRevealed] = useState(false);
  const [everRevealed, setEverRevealed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [hasBackup, setHasBackup] = useState<boolean | null>(null);
  const [restorePass, setRestorePass] = useState("");

  useEffect(() => {
    getWalletBackup(network).then((b) => setHasBackup(!!b)).catch(() => setHasBackup(false));
  }, [network]);

  async function create() {
    if (busy) return;
    if (pass.length < 8) return setError("At least 8 characters.");
    if (pass !== pass2) return setError("Passwords don't match.");
    setBusy(true);
    const existing = await getWalletBackup(network).catch(() => null);
    if (existing) {
      const ok = await askConfirm({
        title: "Replace existing wallet backup?",
        body: `You already have a backed-up ${network} wallet on this account. Creating a new one overwrites that backup — make sure you have saved the old 24 words first.`,
        confirmLabel: "Create & replace",
        danger: true,
      });
      if (!ok) { setBusy(false); return; }
    }
    setError(""); setStep("creating");
    try {
      const p = newPhrase();
      setPhrase(p);
      const wallet = await openWallet(network);
      const acct = await createAccount(wallet, network, p, false);
      const addr = await addressOf(wallet, acct.id);

      const enc = await encryptPhrase(p, pass);
      await saveWalletBackup(network, enc.ciphertext, enc.iv, enc.salt, enc.kdf);

      setRevealed(false);
      setEverRevealed(false);
      setCopied(false);
      setStep("show-phrase");
      (window as { __walletAddr?: string }).__walletAddr = addr;
    } catch (e) {
      const msg = (e as Error).message;
      setError(msg.includes("already in use") ? "Wallet is open in another tab. Close it first, then try again." : msg);
      setStep("passphrase");
    }
    setBusy(false);
  }

  async function restore() {
    if (busy) return;
    if (!restorePass) return setError("Enter your wallet password.");
    setBusy(true); setError("");
    try {
      const backup = await getWalletBackup(network);
      if (!backup) throw new Error("No backup found on your account.");
      const phrase = await decryptPhrase(
        { ciphertext: backup.ciphertext, iv: backup.iv, salt: backup.salt, kdf: "argon2id" },
        restorePass,
      );
      setStep("restoring");
      const wallet = await openWallet(network);
      const acct = await createAccount(wallet, network, phrase, false);
      const addr = await addressOf(wallet, acct.id);
      markWalletCreated(network);
      setStep("done");
      onDone(addr);
    } catch (e) {
      const msg = (e as Error).message;
      setError(
        msg.includes("decrypt") || msg.includes("tag") ? "Wrong password. This is the password you chose when you first created this wallet."
        : msg.includes("already in use") ? "Wallet is open in another tab. Close it first, then try again."
        : msg,
      );
      setStep("restore");
    }
    setBusy(false);
  }

  function startQuiz() {
    const idx = quizIndices(3);
    setQuizIdx(idx);
    setAnswers(["", "", ""]);
    setStep("quiz");
  }

  async function checkQuiz() {
    const words = phrase.split(" ");
    for (let i = 0; i < quizIdx.length; i++) {
      if (answers[i].trim().toLowerCase() !== words[quizIdx[i]]) {
        setError(`Word #${quizIdx[i] + 1} doesn't match. Try again.`);
        return;
      }
    }
    setError("");
    markWalletCreated(network);
    try { await verifyWalletBackup(network); } catch {}
    setStep("done");
    const addr = (window as { __walletAddr?: string }).__walletAddr ?? "";
    delete (window as { __walletAddr?: string }).__walletAddr;
    onDone(addr);
  }

  async function copyPhrase() {
    try {
      await navigator.clipboard.writeText(phrase);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  }

  const btn = { minHeight: 48, padding: "0 20px", borderRadius: 14, border: "2px solid #111", background: "var(--lime)", color: "#111", fontWeight: 800, fontSize: 15, width: "100%" } as const;
  const btnSecondary = { ...btn, background: "transparent", border: "2px solid #9e9682", color: "#4a4436", fontSize: 13 } as const;
  const inp = { minHeight: 46, padding: "0 14px", borderRadius: 12, border: "2px solid #111", background: "#fff", color: "#111", fontSize: 14, width: "100%" } as const;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 440 }}>
      {step === "choose" && <>
        <h2 className="display" style={{ margin: 0, fontSize: 22 }}>Your wallet</h2>
        {hasBackup === null ? (
          <p style={{ margin: 0, fontSize: 13, color: "#4a4436" }}>Checking for an existing wallet backup…</p>
        ) : hasBackup ? (<>
          <p style={{ margin: 0, fontSize: 13, color: "#4a4436" }}>You have a wallet backed up on this account. Enter your wallet password to restore it on this device.</p>
          <button style={btn} onClick={() => { setError(""); setStep("restore"); }}>Restore my wallet</button>
          <button style={btnSecondary} onClick={() => { setError(""); setStep("passphrase"); }}>Create a new wallet instead</button>
        </>) : (<>
          <p style={{ margin: 0, fontSize: 13, color: "#4a4436" }}>Set up a shielded wallet. Contest prizes arrive here automatically.</p>
          <button style={btn} onClick={() => { setError(""); setStep("passphrase"); }}>Create wallet</button>
        </>)}
      </>}

      {step === "restore" && <>
        <h2 className="display" style={{ margin: 0, fontSize: 22 }}>Restore your wallet</h2>
        <p style={{ margin: 0, fontSize: 13, color: "#4a4436" }}>Enter the password you chose when you first created this wallet.</p>
        <input style={inp} type="password" placeholder="Wallet password" value={restorePass} onChange={(e) => setRestorePass(e.target.value)} autoComplete="current-password" />
        {error && <div style={{ color: "#9a2d1d", fontSize: 13, fontWeight: 700 }}>{error}</div>}
        <button style={btn} onClick={restore} disabled={busy}>{busy ? "Restoring…" : "Restore wallet"}</button>
        <button style={btnSecondary} onClick={() => { setError(""); setStep("choose"); }}>← Back</button>
      </>}

      {step === "restoring" && <>
        <h2 className="display" style={{ margin: 0, fontSize: 22 }}>Restoring your wallet…</h2>
        <p style={{ margin: 0, fontSize: 13, color: "#4a4436" }}>Syncing with the network. This takes a moment.</p>
      </>}

      {step === "passphrase" && <>
        <h2 className="display" style={{ margin: 0, fontSize: 22 }}>Set up your wallet</h2>
        <p style={{ margin: 0, fontSize: 13, color: "#4a4436" }}>Choose a strong password. You&apos;ll need it to unlock your wallet and view your recovery words.</p>
        <input style={inp} type="password" placeholder="Password (8+ characters)" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="new-password" />
        <input style={inp} type="password" placeholder="Confirm password" value={pass2} onChange={(e) => setPass2(e.target.value)} autoComplete="new-password" />
        {error && <div style={{ color: "#9a2d1d", fontSize: 13, fontWeight: 700 }}>{error}</div>}
        <button style={btn} onClick={create} disabled={busy}>{busy ? "Creating…" : "Create wallet"}</button>
        {hasBackup && <button style={btnSecondary} onClick={() => { setError(""); setStep("choose"); }}>← Back</button>}
      </>}

      {step === "creating" && <>
        <h2 className="display" style={{ margin: 0, fontSize: 22 }}>Creating your wallet…</h2>
        <p style={{ margin: 0, fontSize: 13, color: "#4a4436" }}>This takes a moment. Your keys are generated on this device only.</p>
      </>}

      {step === "show-phrase" && <>
        <h2 className="display" style={{ margin: 0, fontSize: 22 }}>Save your 24 recovery words</h2>
        <p style={{ margin: 0, fontSize: 13, color: "#4a4436" }}>These 24 words are the only way to recover your wallet if you lose access. Write them on paper and keep them safe.</p>
        <div style={{ position: "relative" }}>
          <div style={{
            background: "#fff", border: "2px solid #111", borderRadius: 14, padding: 14,
            display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "6px 10px",
            filter: revealed ? "none" : "blur(6px)",
            userSelect: revealed ? "text" : "none",
            transition: "filter 0.3s ease",
          }}>
            {phrase.split(" ").map((w, i) => (
              <span key={i} style={{ fontSize: 13, fontWeight: 600 }}><b style={{ color: "#4a4436", fontWeight: 500 }}>{i + 1}.</b> {w}</span>
            ))}
          </div>
          {!revealed && (
            <button type="button" onClick={() => { setRevealed(true); setEverRevealed(true); }} style={{
              position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center",
              background: "rgba(255,255,255,0.3)", border: 0, borderRadius: 14, cursor: "pointer",
              fontSize: 15, fontWeight: 800, color: "#111", gap: 6,
            }}>
              👁 Reveal words
            </button>
          )}
        </div>
        {revealed && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <button type="button" onClick={() => setRevealed(false)} style={{ ...btnSecondary, display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
              🙈 Blur words
            </button>
            <button type="button" onClick={copyPhrase} style={{ ...btnSecondary, display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
              {copied ? "✓ Copied" : "📋 Copy 24 words"}
            </button>
          </div>
        )}
        {error && <div style={{ color: "#9a2d1d", fontSize: 13, fontWeight: 700 }}>{error}</div>}
        <button style={btn} onClick={startQuiz} disabled={!everRevealed}>I&apos;ve saved them — continue</button>
        <button style={btnSecondary} onClick={() => { setStep("passphrase"); setRevealed(false); setEverRevealed(false); setCopied(false); }}>← Back</button>
      </>}

      {step === "quiz" && <>
        <h2 className="display" style={{ margin: 0, fontSize: 22 }}>Confirm your recovery words</h2>
        <p style={{ margin: 0, fontSize: 13, color: "#4a4436" }}>Enter the requested words to prove you saved them.</p>
        {quizIdx.map((idx, i) => (
          <div key={idx} style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 13, fontWeight: 700, minWidth: 60 }}>Word #{idx + 1}</span>
            <input style={inp} value={answers[i]} onChange={(e) => { const a = [...answers]; a[i] = e.target.value; setAnswers(a); }} autoComplete="off" autoCapitalize="off" />
          </div>
        ))}
        {error && <div style={{ color: "#9a2d1d", fontSize: 13, fontWeight: 700 }}>{error}</div>}
        <button style={btn} onClick={checkQuiz}>Verify</button>
        <button style={btnSecondary} onClick={() => { setStep("show-phrase"); setError(""); }}>← Back to recovery words</button>
      </>}

      {step === "done" && <>
        <h2 className="display" style={{ margin: 0, fontSize: 22 }}>Wallet ready</h2>
        <p style={{ margin: 0, fontSize: 13, color: "#4a4436" }}>Your shielded wallet is set up. Prizes arrive here automatically.</p>
      </>}
    </div>
  );
}
