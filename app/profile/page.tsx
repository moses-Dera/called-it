"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { BottomNav, Img, TopBar } from "@/components/ui";
import { cloudReady, myTipsterProfile, saveTipsterProfile, setUsername, signInWithGoogle, signOut, useCloud, useMyHandle, usePlayerStats, useNetwork, myPrivacy, setPrivacy, type Privacy } from "@/lib/cloud";
import { isShielded, saveProfile, short, totals, useStore } from "@/lib/store";
import { hasWallet, useWalletSync, zecOf } from "@/lib/wallet-sync";
import { WalletSetup } from "@/components/wallet-setup";
import { WalletStatus } from "@/components/wallet-status";

export default function Profile() {
  const s = useStore();
  const network = useNetwork();
  const t = totals(s);
  const cloud = useCloud();
  const user = cloud.session?.user;
  const stats = usePlayerStats();
  const streak = stats?.streak ?? 0;
  const [name, setName] = useState<string | null>(null), [addr, setAddr] = useState<string | null>(null), [msg, setMsg] = useState("");
  const [addrCopied, setAddrCopied] = useState(false);
  const [showWalletSetup, setShowWalletSetup] = useState(false);
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  const hasInApp = !!user && hasWallet(network);
  const ws = useWalletSync(network, hasInApp, false);
  const [cloudBackup, setCloudBackup] = useState<boolean | null>(null);
  useEffect(() => {
    if (!user || hasInApp) return;
    import("@/lib/cloud").then((m) => m.getWalletBackup(network)).then((b) => setCloudBackup(!!b)).catch(() => setCloudBackup(false));
  }, [user, hasInApp, network]);
  const nameV = name ?? s.profile.name, addrV = addr ?? s.profile.address;

  // Auto-save wallet address when in-app wallet is ready but no profile address set
  useEffect(() => {
    if (hasInApp && ws.address && !s.profile.address && !addr) {
      saveProfile({ address: ws.address });
      setAddr(ws.address);
    }
  }, [hasInApp, ws.address, s.profile.address, addr]);
  const myHandle = useMyHandle();
  const [handle, setHandle] = useState<string | null>(null);
  const handleV = handle ?? myHandle ?? "";

  async function save() {
    if (addrV.trim() && !isShielded(addrV, network)) return setMsg(network === "testnet" ? "That isn't a complete testnet shielded address (utest1… or ztestsapling1…). Copy it again from your wallet." : "That isn't a complete shielded address. Copy it again from your wallet: it starts with u1 or zs1.");
    saveProfile({ name: nameV.trim().slice(0, 24), address: addrV.trim() });
    const h = handleV.trim().replace(/^@/, "").toLowerCase();
    if (user && h && h !== myHandle) {
      try { await setUsername(h); setHandle(null); } catch (e) { return setMsg(e instanceof Error ? e.message : "Could not save the username."); }
    }
    setMsg("Saved.");
  }
  return (
    <main className="screen wide hub">
      <TopBar eyebrow="Profile" title={s.profile.name || "Your profile"} />
      <div className="profile-body" style={{ padding: "4px 18px 24px", display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="profile-col">
          <section style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <Img n={`avatar_${s.profile.avatar}`} size={76} alt="Your avatar" style={{ borderRadius: 22, border: "3px solid var(--lime)", flexShrink: 0 }} />
            <div className="profile-stats">
              {([["Ranked", t.ranked], ["Practice", t.points - t.ranked], ["Seals", s.seals.length], ["Streak", streak]] as const).map(([k, v]) => (
                <div key={k} style={{ background: k === "Streak" && streak >= 3 ? "rgba(255,107,53,.2)" : "var(--panel)", border: `2px solid ${k === "Streak" && streak >= 3 ? "#FF6B35" : "var(--line)"}`, borderRadius: 14, padding: "8px 4px", textAlign: "center" }}><div className="display" style={{ fontSize: 20 }}>{v}{k === "Streak" && streak >= 3 ? "🔥" : ""}</div><div style={{ fontSize: 10, fontWeight: 700, color: "var(--muted)" }}>{k}</div></div>
              ))}
            </div>
          </section>

          {streak >= 3 && (
            <div style={{ background: "rgba(255,107,53,.12)", border: "2px solid #FF6B35", borderRadius: 14, padding: "8px 14px", fontSize: 13, fontWeight: 700, color: "#FF6B35" }}>
              Streak bonus active: {streak >= 14 ? "3x" : streak >= 7 ? "2x" : "1.5x"} multiplier on all scored points!
              {streak < 7 ? ` Reach 7 days for 2x.` : streak < 14 ? ` Reach 14 days for 3x.` : ""}
            </div>
          )}

          <PlayerBadges />

          <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <span className="eyebrow" style={{ color: "var(--muted)" }}>Pick your avatar</span>
            <div className="avatars" style={{ display: "grid", gridTemplateColumns: "repeat(8, minmax(0, 1fr))", gap: 6 }}>
              {Array.from({ length: 8 }, (_, i) => i + 1).map((n) => (
                <button key={n} aria-label={`Avatar ${n}`} aria-pressed={s.profile.avatar === n} onClick={() => saveProfile({ avatar: n })} style={{ padding: 0, background: "transparent", border: 0, minHeight: 44 }}>
                  <Img n={`avatar_${n}`} size={40} style={{ width: "100%", height: "auto", aspectRatio: "1", borderRadius: 12, border: `3px solid ${s.profile.avatar === n ? "var(--lime)" : "transparent"}` }} />
                </button>
              ))}
            </div>
          </section>

          {user && !hasInApp && !showWalletSetup && (
            <section className="paper" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
              <span className="eyebrow" style={{ color: "#5b6b12" }}>Called It wallet</span>
              <span style={{ fontSize: 13, fontWeight: 600, color: "#111" }}>{cloudBackup ? "Your wallet backup is on this account. Restore it to start receiving prizes again." : "Get a shielded wallet built into the app. Contest prizes arrive here automatically."}</span>
              <button className="btn" style={{ background: "var(--lime)", color: "#111", border: "2px solid #111" }} onClick={() => setShowWalletSetup(true)}>{cloudBackup ? "Restore wallet" : "Set up wallet"}</button>
            </section>
          )}
          {showWalletSetup && !hasInApp && (
            <section className="paper" style={{ padding: 16 }}>
              <WalletSetup network={network} onDone={(a) => { setShowWalletSetup(false); if (a && !s.profile.address) { saveProfile({ address: a }); setAddr(a); } }} />
            </section>
          )}
          {hasInApp && (
            <section className="paper" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span className="eyebrow" style={{ color: "#5b6b12" }}>Called It wallet · shielded</span>
                <WalletStatus />
              </div>
              <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                <span className="display" style={{ fontSize: 36 }}>{ws.balance ? zecOf(ws.balance.spendable) : ws.status === "error" ? "—" : "…"}</span>
                <b style={{ fontSize: 14, color: "#111" }}>{network === "testnet" ? "TAZ" : "ZEC"}</b>
              </div>
              {ws.balance && ws.balance.total > ws.balance.spendable && (
                <div style={{ fontSize: 12, fontWeight: 700, color: "#5b6b12" }}>
                  +{zecOf(ws.balance.total - ws.balance.spendable)} {network === "testnet" ? "TAZ" : "ZEC"} confirming
                </div>
              )}
              {!ws.balance && ws.status === "error" && ws.error && (
                <div style={{ fontSize: 12, fontWeight: 700, color: "var(--red, #FF6252)" }}>{ws.error}</div>
              )}
              {ws.missingAccount ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <div style={{ fontSize: 13, color: "#4a4436", lineHeight: 1.4 }}>Wallet storage was cleared on this device. Restore from your cloud backup to continue.</div>
                  <button className="btn" style={{ background: "var(--lime)", color: "#111", border: "2px solid #111", fontSize: 13 }} onClick={() => setShowWalletSetup(true)}>Restore wallet</button>
                </div>
              ) : ws.address ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <span style={{ fontSize: 11, fontWeight: 800, color: "#4a4436" }}>YOUR ADDRESS</span>
                  <button onClick={() => { navigator.clipboard?.writeText(ws.address!); setAddrCopied(true); setTimeout(() => setAddrCopied(false), 2000); }} style={{ background: "#fff", color: "#111", border: "2px solid #111", borderRadius: 12, padding: "8px 10px", fontSize: 12, textAlign: "left", overflowWrap: "anywhere", cursor: "pointer" }} className="mono">{ws.address}</button>
                  <span style={{ fontSize: 11, fontWeight: addrCopied ? 700 : 400, color: addrCopied ? "#3d6b00" : "#4a4436" }}>{addrCopied ? "Copied ✓" : "Tap to copy"}</span>
                </div>
              ) : (
                <div style={{ fontSize: 12, color: "#4a4436" }}>{ws.status === "error" ? (ws.error || "Could not open wallet.") : "Opening local wallet…"}</div>
              )}
              <Link href="/vault" className="btn" style={{ background: "#111", color: "var(--lime)", border: 0, textAlign: "center", fontSize: 14 }}>Send, receive and proofs</Link>
            </section>
          )}

          {user && <PrivacySettings />}

          {user && <TipsterSettings />}
        </div>

        <div className="profile-col">
          <section className="paper p-form" style={{ padding: 18, display: "flex", flexDirection: "column", gap: 10 }}>
            {user && <>
              <label htmlFor="uname" style={{ fontSize: 12, fontWeight: 800 }}>Username</label>
              <div style={{ display: "flex", alignItems: "center", height: 48, borderRadius: 14, border: "2px solid #111", background: "#fff", padding: "0 12px", gap: 2 }}>
                <b style={{ color: "#4a4436", fontSize: 16 }}>@</b>
                <input id="uname" value={handleV} onChange={(e) => setHandle(e.target.value.replace(/^@/, ""))} maxLength={20} autoComplete="off" spellCheck={false} style={{ flex: 1, minWidth: 0, height: "100%", border: 0, outline: "none", background: "transparent", color: "#111", fontSize: 16, fontWeight: 600 }} />
              </div>
              {myHandle && <Link href={`/@${myHandle}`} style={{ fontSize: 12, fontWeight: 700, color: "#4a4436", textDecoration: "underline" }}>Your page: called-it-kappa.vercel.app/@{myHandle}</Link>}
            </>}
            <label htmlFor="name" style={{ fontSize: 12, fontWeight: 800 }}>Display name</label>
            <input id="name" value={nameV} onChange={(e) => setName(e.target.value)} placeholder="What friends see" maxLength={24} autoComplete="nickname" style={{ height: 48, borderRadius: 14, border: "2px solid #111", background: "#fff", color: "#111", padding: "0 12px", fontSize: 16, fontWeight: 600 }} />
            {mounted && !hasInApp && !hasWallet(network) && <>
              <label htmlFor="addr" style={{ fontSize: 12, fontWeight: 800, marginTop: 4 }}>Prize wallet (shielded Zcash address)</label>
              <input id="addr" value={addrV} onChange={(e) => setAddr(e.target.value)} placeholder="Paste your Zcash address" autoComplete="off" spellCheck={false} className="mono" style={{ height: 48, borderRadius: 14, border: "2px solid #111", background: "#fff", color: "#111", padding: "0 12px", fontSize: 13 }} />
              <div style={{ fontSize: 12, color: "#4a4436", lineHeight: 1.5 }}>Contest prizes are paid straight here. Only the sponsor paying you sees it.{s.profile.address ? ` Current: ${short(s.profile.address)}` : ""}</div>
            </>}
            <button className="btn" style={{ background: "#111", color: "var(--lime)", border: 0 }} onClick={save}>Save profile</button>
            {msg && <div role="status" style={{ fontSize: 13, fontWeight: 700 }}>{msg}</div>}
          </section>

          <section style={{ background: "var(--panel)", border: "2px solid var(--line)", borderRadius: 20, padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
            <span className="display" style={{ fontSize: 18 }}>Account</span>
            {user ? (
              <>
                <div style={{ fontSize: 13, color: "#c9d3de", lineHeight: 1.5 }}>Signed in as <b style={{ color: "var(--text)" }}>{user.email}</b>. Your profile, points and seal proofs are backed up, and your sealed moves follow you to any device where you sign in. Other players can never see them before the reveal.</div>
                <div role="status" style={{ fontSize: 12, fontWeight: 700, color: cloud.status === "error" || cloud.status === "offline" || cloud.status === "syncing" ? "var(--amber)" : "var(--lime)" }}>{cloud.status === "error" || cloud.status === "offline" ? "Syncing…" : cloud.status === "syncing" ? "Syncing…" : "Backed up"}</div>
                <button className="btn btn-quiet" onClick={signOut}>Sign out</button>
              </>
            ) : (
              <>
                <div style={{ fontSize: 13, color: "#c9d3de", lineHeight: 1.5 }}>You&apos;re playing as a guest. Your seals, points and profile are stored on this device only.</div>
                <button className="btn btn-paper" disabled={!cloudReady} style={{ opacity: cloudReady ? 1 : 0.6 }} onClick={signInWithGoogle}>{cloudReady ? "Sign in with Google" : "Sign in with Google (not connected yet)"}</button>
                {cloud.status === "error" && <div role="alert" style={{ fontSize: 12, fontWeight: 700, color: "var(--red)" }}>{cloud.error}</div>}
              </>
            )}
            <div className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>player id {s.player}</div>
          </section>
        </div>
      </div>
      <BottomNav active="/profile" />
    </main>
  );
}

const BADGE_DEFS: { key: string; label: string; desc: string; check: (s: Record<string, number>) => boolean; bg: string }[] = [
  { key: "first_seal", label: "First Seal", desc: "Sealed your first call", check: (s) => (s.total_seals ?? 0) >= 1, bg: "var(--sky)" },
  { key: "called_it", label: "Called It!", desc: "Got an exact score", check: (s) => (s.called_it ?? 0) >= 1, bg: "var(--lime)" },
  { key: "sniper", label: "Sniper", desc: "5 exact scores", check: (s) => (s.exact_scores ?? 0) >= 5, bg: "var(--amber)" },
  { key: "early_bird", label: "Early Bird", desc: "Sealed 24h+ before kickoff", check: (s) => (s.early_birds ?? 0) >= 1, bg: "#FFD84D" },
  { key: "ten_seals", label: "Regular", desc: "10 seals", check: (s) => (s.total_seals ?? 0) >= 10, bg: "var(--lilac)" },
  { key: "fifty_seals", label: "Veteran", desc: "50 seals", check: (s) => (s.total_seals ?? 0) >= 50, bg: "var(--pink)" },
  { key: "century", label: "Century", desc: "100+ ranked points", check: (s) => (s.total_ranked ?? 0) >= 100, bg: "#5AB8FF" },
  { key: "oracle", label: "Oracle", desc: "10 exact scores", check: (s) => (s.exact_scores ?? 0) >= 10, bg: "var(--red)" },
  { key: "streak_3", label: "On Fire", desc: "3-day streak (1.5x)", check: (s) => (s.streak ?? 0) >= 3, bg: "#FF6B35" },
  { key: "streak_7", label: "Iron Will", desc: "7-day streak (2x)", check: (s) => (s.streak ?? 0) >= 7, bg: "#E63946" },
  { key: "streak_14", label: "Unstoppable", desc: "14-day streak (3x)", check: (s) => (s.streak ?? 0) >= 14, bg: "#9B2335" },
  { key: "streak_30", label: "Month King", desc: "30-day streak", check: (s) => (s.streak ?? 0) >= 30, bg: "#FFD700" },
  { key: "hundred_seals", label: "Legend", desc: "100 seals", check: (s) => (s.total_seals ?? 0) >= 100, bg: "#C6F432" },
];

/** Who can see you: stats on your public page, and whether your name shows up in player search. */
function PrivacySettings() {
  const [p, setP] = useState<Privacy | null>(null), [msg, setMsg] = useState("");
  useEffect(() => { myPrivacy().then((x) => setP(x ?? { show_stats: false, searchable: true })).catch(() => setP({ show_stats: false, searchable: true })); }, []);
  if (!p) return null;
  async function change(next: Privacy) {
    const before = p; setP(next); setMsg("");
    try { await setPrivacy(next); setMsg("Saved."); } catch (e) { setP(before); setMsg(e instanceof Error ? e.message : "Could not save."); }
  }
  const row = (label: string, hint: string, on: boolean, flip: () => void) => (
    <label style={{ display: "flex", alignItems: "center", gap: 12, cursor: "pointer" }}>
      <span style={{ flex: 1, display: "flex", flexDirection: "column", gap: 2 }}><b style={{ fontSize: 14 }}>{label}</b><span style={{ fontSize: 12, color: "#c9d3de", lineHeight: 1.4 }}>{hint}</span></span>
      <input type="checkbox" role="switch" checked={on} onChange={flip} style={{ width: 22, height: 22, accentColor: "var(--lime)" }} />
    </label>
  );
  return (
    <section style={{ background: "var(--panel)", border: "2px solid var(--line)", borderRadius: 20, padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
      <span className="display" style={{ fontSize: 18 }}>Privacy</span>
      {row("Show my stats on my public page", "Points and contest wins. Off: people see only your name and avatar. Your ZEC total is always private.", p.show_stats, () => change({ ...p, show_stats: !p.show_stats }))}
      {row("Find me by name in search", "Off: people can still reach you by your exact @username.", p.searchable, () => change({ ...p, searchable: !p.searchable }))}
      {msg && <div role="status" style={{ fontSize: 12, fontWeight: 700 }}>{msg}</div>}
    </section>
  );
}

function TipsterSettings() {
  const [loaded, setLoaded] = useState(false);
  const handle = useMyHandle() ?? "";
  const [bio, setBio] = useState(""), [isPublic, setIsPublic] = useState(false);
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    myTipsterProfile().then((p) => {
      if (p) { setBio(p.bio ?? ""); setIsPublic(p.public_record); }
      setLoaded(true);
    });
  }, []);

  async function save(nextPublic: boolean) {
    const h = handle;
    if (!h) return setMsg({ ok: false, text: "Your username is still being set up. Try again in a moment." });
    setBusy(true); setMsg(null);
    try {
      await saveTipsterProfile(h, bio.trim(), nextPublic);
      setIsPublic(nextPublic);
      setMsg({ ok: true, text: nextPublic ? "Your record is public." : "Your record is private. It keeps its history, and your Classic Calls still cannot be deleted." });
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : "Could not save." }); }
    setBusy(false);
  }

  if (!loaded) return null;
  return (
    <section style={{ background: "var(--panel)", border: "2px solid var(--line)", borderRadius: 20, padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
      <span className="display" style={{ fontSize: 18 }}>Public tipster record</span>
      <div style={{ fontSize: 13, color: "#c9d3de", lineHeight: 1.5 }}>Show every call you seal on your @{handle || "username"} page after full time. Calls on a public record can never be deleted.</div>
      <label htmlFor="bio" style={{ fontSize: 12, fontWeight: 800 }}>Short bio</label>
      <input id="bio" value={bio} onChange={(e) => setBio(e.target.value)} placeholder="Leagues you cover" maxLength={140} style={{ height: 48, borderRadius: 14, border: "2px solid var(--line)", background: "var(--ink)", color: "var(--text)", padding: "0 12px", fontSize: 15 }} />
      {isPublic ? (
        <>
          <Link href={`/tipster/${handle}`} className="btn" style={{ background: "var(--lime)", color: "#111" }}>View my public record</Link>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
            <button className="btn btn-quiet" disabled={busy} onClick={() => save(true)}>Save changes</button>
            <button className="btn btn-quiet" disabled={busy} onClick={() => save(false)}>Make private</button>
          </div>
        </>
      ) : (
        <button className="btn" disabled={busy} style={{ background: "var(--lime)", color: "#111" }} onClick={() => save(true)}>Make my record public</button>
      )}
      {msg && <div role={msg.ok ? "status" : "alert"} style={{ fontSize: 13, fontWeight: 700, color: msg.ok ? "var(--lime)" : "var(--red)" }}>{msg.text}</div>}
    </section>
  );
}

function PlayerBadges() {
  const stats = usePlayerStats();
  if (!stats) return null;
  const earned = BADGE_DEFS.filter((b) => b.check(stats));
  if (earned.length === 0) return null;
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <span className="eyebrow" style={{ color: "var(--muted)" }}>Badges</span>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(100px, 1fr))", gap: 8 }}>
        {earned.map((b) => {
          const on = true;
          return (
            <div key={b.key} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4, padding: "10px 6px", borderRadius: 14, background: on ? b.bg : "var(--panel)", border: `2px solid ${on ? "#111" : "var(--line)"}`, opacity: on ? 1 : 0.4, textAlign: "center" }}>
              <span style={{ fontSize: 20 }}>{on ? "★" : "☆"}</span>
              <span style={{ fontSize: 11, fontWeight: 800, color: on ? "#111" : "var(--muted)" }}>{b.label}</span>
              <span style={{ fontSize: 10, fontWeight: 600, color: on ? "#4a4436" : "var(--muted)" }}>{b.desc}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
