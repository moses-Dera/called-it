"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { TopBar, Img } from "@/components/ui";
import { SignInPill } from "@/components/account";
import { Chips } from "@/components/chips";
import { cloudReady, cloudRpc, signInWithGoogle, useCloud, useFixtures } from "@/lib/cloud";
import { phaseOf } from "@/lib/data";
import { OTHER_LEAGUE } from "@/lib/leagues";
import { openShare } from "@/components/share-sheet";

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 52);
const field: React.CSSProperties = { height: 46, borderRadius: 12, border: "2px solid #111", background: "#fff", color: "#111", padding: "0 12px", fontSize: 15, width: "100%", boxSizing: "border-box" };

export default function NewDerby() {
  const router = useRouter();
  const session = useCloud().session;
  const signedIn = !!session;
  const fixtures = useFixtures();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => { setNow(Date.now()); }, []);

  const [title, setTitle] = useState("");
  const [pick, setPick] = useState<string[]>([]);
  const [prize, setPrize] = useState("");
  const [split, setSplit] = useState<"top3" | "winner">("top3");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [created, setCreated] = useState<string | null>(null);

  const upcoming = now ? fixtures.filter((f) => phaseOf(f, now) === "upcoming").sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff)) : [];
  const leagues = useMemo(() => {
    const m = new Map<string, number>();
    for (const f of upcoming) m.set(f.league || OTHER_LEAGUE, (m.get(f.league || OTHER_LEAGUE) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => (a[0] === OTHER_LEAGUE ? 1 : 0) - (b[0] === OTHER_LEAGUE ? 1 : 0) || b[1] - a[1]);
  }, [upcoming]);
  const [league, setLeague] = useState<string | null>(null);
  const shown = league ?? leagues[0]?.[0] ?? null;
  const inLeague = upcoming.filter((f) => (f.league || OTHER_LEAGUE) === shown);
  const allPicked = inLeague.length > 0 && inLeague.every((f) => pick.includes(f.id));

  const userName = session?.user?.user_metadata?.full_name?.split(" ")[0] || "A friend";

  async function create() {
    if (!title.trim()) return setMsg("Give your derby a name.");
    if (!pick.length) return setMsg("Pick at least one match.");
    const zec = Number(prize || 0);
    if (!(zec >= 0)) return setMsg("Prize should be a number (or leave blank for free).");
    setBusy(true); setMsg("");
    try {
      // Auto-become sponsor if not already (uses display name)
      const name = session?.user?.user_metadata?.full_name || "Player";
      try { await cloudRpc("become_sponsor", { p_name: name }); } catch {}
      const id = `${slug(title) || "derby"}-${Math.random().toString(36).slice(2, 6)}`;
      await cloudRpc("sponsor_save_contest", {
        p_id: id, p_title: title, p_fixtures: pick, p_prize: zec,
        p_structure: split === "winner" ? "custom" : "top3",
        p_custom_shares: split === "winner" ? [100] : null,
        p_entry_deadline: null, p_opens_at: null, p_description: null,
        p_logo: null, p_color: null, p_url: null, p_game: "football",
        p_ends_at: null,
      });
      // Auto-join the creator
      try { await cloudRpc("join_contest", { p_id: id, p_referrer: null }); } catch {}
      setCreated(id);
    } catch (e) { setMsg(e instanceof Error ? e.message : "Could not create derby."); }
    setBusy(false);
  }

  function share() {
    if (!created) return;
    const url = `${window.location.origin}/contest/${created}`;
    openShare({ title: `Join my derby: ${title}`, text: `${userName} created a prediction derby on Called It. Join and prove you know football better!`, url });
  }

  if (created) {
    return (
      <main className="screen">
        <TopBar eyebrow="Prediction Derby" title="Derby created!" />
        <div style={{ padding: "20px 20px 32px", display: "flex", flexDirection: "column", gap: 16, alignItems: "center", textAlign: "center" }}>
          <Img n="seal" size={120} alt="Created" className="stamp" />
          <h2 className="display" style={{ margin: 0, fontSize: 28 }}>{title}</h2>
          <p style={{ margin: 0, fontSize: 14, color: "#c9d3de", lineHeight: 1.5 }}>{pick.length} match{pick.length === 1 ? "" : "es"} · {Number(prize || 0) > 0 ? `${prize} ZEC prize` : "Free — bragging rights"} · {split === "winner" ? "Winner takes all" : "Top 3 share"}</p>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, width: "100%", maxWidth: 400 }}>
            <button className="btn" onClick={share} style={{ background: "var(--lime)", color: "#111", border: "2px solid #111", fontWeight: 800 }}>Share with friends</button>
            <Link href={`/contest/${created}`} className="btn btn-paper" style={{ fontWeight: 800, textAlign: "center" }}>View derby</Link>
          </div>
          <Link href="/contests" style={{ fontSize: 13, fontWeight: 700, color: "var(--lime)", textDecoration: "underline" }}>← All contests</Link>
        </div>
      </main>
    );
  }

  return (
    <main className="screen wide hub hub-pad">
      <TopBar eyebrow="Prediction Derby" title="Challenge your friends" />
      <div style={{ padding: "0 0 24px", display: "flex", flexDirection: "column", gap: 16, maxWidth: 560 }}>
        <p style={{ margin: 0, fontSize: 14, color: "#c9d3de", lineHeight: 1.5 }}>Pick this weekend&apos;s matches, invite your crew, and see who calls it best. Everyone seals predictions before kickoff — no peeking, no changing.</p>

        {!cloudReady ? <p style={{ color: "var(--muted)" }}>Accounts are not configured.</p> : !signedIn ? (
          <section className="paper" style={{ padding: 18, display: "flex", alignItems: "center", gap: 12 }}>
            <span style={{ flex: 1, fontSize: 14, fontWeight: 700, color: "#111" }}>Sign in to create a derby.</span><SignInPill />
          </section>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <section className="paper" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12, color: "#111" }}>
              <label style={{ fontSize: 12, fontWeight: 800 }}>Derby name</label>
              <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Weekend PL Derby" maxLength={80} style={field} />

              <label style={{ fontSize: 12, fontWeight: 800 }}>Pick matches</label>
              {leagues.length === 0 && <div style={{ fontSize: 13, color: "#4a4436" }}>No upcoming matches yet. They&apos;re imported automatically every day.</div>}
              {leagues.length > 0 && <Chips label="League" value={shown ?? ""} onChange={(v) => setLeague(v)} options={leagues.map(([l, n]) => [l, `${l} (${n})`] as const)} light />}
              {shown && (
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <button type="button" onClick={() => { if (allPicked) setPick(pick.filter((p) => !inLeague.some((f) => f.id === p))); else setPick([...new Set([...pick, ...inLeague.map((f) => f.id)])]); }} style={{ alignSelf: "flex-start", background: "none", border: 0, fontWeight: 800, textDecoration: "underline", color: "#111", minHeight: 32, fontSize: 12, padding: 0 }}>
                    {allPicked ? `Deselect all ${inLeague.length}` : `Select all ${inLeague.length} matches`}
                  </button>
                  {inLeague.map((f) => {
                    const on = pick.includes(f.id);
                    return (
                      <button key={f.id} type="button" onClick={() => setPick(on ? pick.filter((p) => p !== f.id) : [...pick, f.id])} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", borderRadius: 12, border: `2px solid ${on ? "#111" : "#ddd"}`, background: on ? "var(--lime)" : "#fff", color: "#111", textAlign: "left", minHeight: 44 }}>
                        <span style={{ width: 20, height: 20, borderRadius: 6, border: `2px solid ${on ? "#111" : "#bbb"}`, background: on ? "#111" : "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, color: "var(--lime)", fontWeight: 800, flexShrink: 0 }}>{on ? "✓" : ""}</span>
                        <span style={{ flex: 1, fontSize: 13, fontWeight: 700 }}>{f.home} vs {f.away}</span>
                        <span style={{ fontSize: 11, fontWeight: 600, color: "#666" }}>{f.when}</span>
                      </button>
                    );
                  })}
                </div>
              )}
              {pick.length > 0 && <div style={{ fontSize: 13, fontWeight: 800, color: "#5b6b12" }}>{pick.length} match{pick.length === 1 ? "" : "es"} selected</div>}
            </section>

            <section className="paper" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12, color: "#111" }}>
              <label style={{ fontSize: 12, fontWeight: 800 }}>Prize (optional)</label>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <input type="number" value={prize} onChange={(e) => setPrize(e.target.value)} placeholder="0" min={0} step={0.01} style={{ ...field, maxWidth: 120 }} />
                <span style={{ fontSize: 14, fontWeight: 800 }}>ZEC</span>
              </div>
              <div style={{ fontSize: 12, color: "#4a4436", lineHeight: 1.5 }}>Leave blank or 0 for free — bragging rights only. If you add a prize, you pay winners directly from your wallet after the derby ends.</div>

              <label style={{ fontSize: 12, fontWeight: 800, marginTop: 4 }}>How to split the prize</label>
              <div style={{ display: "flex", gap: 8 }}>
                {([["top3", "Top 3 share (50/30/20)"], ["winner", "Winner takes all"]] as const).map(([k, l]) => (
                  <button key={k} type="button" onClick={() => setSplit(k)} style={{ flex: 1, minHeight: 40, borderRadius: 12, border: `2px solid ${split === k ? "#111" : "#ddd"}`, background: split === k ? "var(--lime)" : "#fff", color: "#111", fontWeight: 700, fontSize: 12 }}>{l}</button>
                ))}
              </div>
            </section>

            {msg && <div role="status" style={{ fontSize: 13, fontWeight: 700, color: "var(--pink)" }}>{msg}</div>}
            <button className="btn btn-primary" disabled={busy} onClick={create} style={{ boxShadow: "0 6px 0 #111" }}>{busy ? "Creating…" : "Create derby"}</button>
          </div>
        )}

        <section style={{ background: "var(--panel)", border: "2px solid var(--line)", borderRadius: 20, padding: 16, display: "flex", flexDirection: "column", gap: 8 }}>
          <span className="eyebrow" style={{ color: "var(--lime)" }}>How it works</span>
          <div style={{ fontSize: 13, color: "#c9d3de", lineHeight: 1.55 }}>1. Pick matches and name your derby. Add a ZEC prize if you want.</div>
          <div style={{ fontSize: 13, color: "#c9d3de", lineHeight: 1.55 }}>2. Share the link with friends. They join and seal their predictions before kickoff.</div>
          <div style={{ fontSize: 13, color: "#c9d3de", lineHeight: 1.55 }}>3. After all matches finish, the leaderboard settles. Close calls earn more points (tiered scoring).</div>
          <div style={{ fontSize: 13, color: "#c9d3de", lineHeight: 1.55 }}>4. If there&apos;s a prize, you pay winners directly — Called It never holds your money.</div>
        </section>
      </div>
    </main>
  );
}
