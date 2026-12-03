"use client";
import Link from "next/link";
import { openShare } from "@/components/share-sheet";
import { useMemo, useState } from "react";
import { CardBack, Flip, Img, TopBar } from "@/components/ui";
import { fixtureOf } from "@/lib/data";
import { addReward, markRevealed, useStore, verifySeal, type Seal } from "@/lib/store";
import { claimClassic, cloudReady, signInWithGoogle, useCloud, useFixtures, useFixtureRevealStats, type Claim } from "@/lib/cloud";
import { useTelegram } from "@/lib/telegram";

const FINAL = { home: 2, away: 1 };
function score(move: string) {
  const [h, a] = move.split("|")[0].split("-").map(Number);
  const exact = h === FINAL.home && a === FINAL.away;
  const result = Math.sign(h - a) === Math.sign(FINAL.home - FINAL.away);
  const goalsOff = Math.abs(h - FINAL.home) + Math.abs(a - FINAL.away);
  const goalDiffMatch = (h - a) === (FINAL.home - FINAL.away);
  const oneTeamCorrect = h === FINAL.home || a === FINAL.away;
  const base = exact ? 50 : result && goalsOff === 1 ? 25 : result && goalsOff === 2 ? 15 : result ? 10 : goalDiffMatch ? 8 : oneTeamCorrect ? 3 : 0;
  const tier = exact ? "Exact score" : result && goalsOff <= 2 ? `Right result (${goalsOff} goal${goalsOff > 1 ? "s" : ""} off)` : result ? "Correct result" : goalDiffMatch ? "Goal difference" : oneTeamCorrect ? "One team correct" : "Wrong";
  const lines = [{ label: tier, v: base }];
  return { exact, result, lines, total: base * 2, h, a };
}
const COLS = ["#C6F432", "#FFB547", "#5AB8FF", "#FF8FB1", "#B9A5FF", "#FFD84D"];

function playRevealSound(win: boolean) {
  try {
    const ctx = new AudioContext();
    if (win) {
      // Rising two-tone chime
      [440, 660].forEach((freq, i) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = "sine"; o.frequency.setValueAtTime(freq, ctx.currentTime + i * 0.12);
        g.gain.setValueAtTime(0.25, ctx.currentTime + i * 0.12);
        g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.12 + 0.3);
        o.connect(g).connect(ctx.destination);
        o.start(ctx.currentTime + i * 0.12); o.stop(ctx.currentTime + i * 0.12 + 0.3);
      });
    } else {
      // Descending note
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "sine"; o.frequency.setValueAtTime(400, ctx.currentTime);
      o.frequency.exponentialRampToValueAtTime(200, ctx.currentTime + 0.25);
      g.gain.setValueAtTime(0.2, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
      o.connect(g).connect(ctx.destination);
      o.start(); o.stop(ctx.currentTime + 0.3);
    }
    setTimeout(() => ctx.close(), 600);
  } catch {}
}

export default function Reveal() {
  const seals = useStore().seals;
  const fixtures = useFixtures();
  const [shown, setShown] = useState<Seal | null>(null);
  const [check, setCheck] = useState<{ hashOk: boolean; anchored: boolean } | null>(null);
  const [claim, setClaim] = useState<Claim | { status: "error"; message: string } | null>(null);
  const { haptic, shareToTelegram } = useTelegram();
  const signedIn = !!useCloud().session;
  const pending = seals.find((s) => s.game === "classic" && !s.revealed && !!s.move);
  const seal = shown ?? pending ?? null;
  const sc = useMemo(() => (seal ? score(seal.move) : null), [seal]);
  const open = !!shown;
  const revealStats = useFixtureRevealStats(open ? seal?.round ?? null : null);

  async function flip() {
    if (!seal || open) return;
    const c = await verifySeal(seal);
    setCheck(c); setShown(seal);
    if (!c.hashOk) return;
    markRevealed(seal.id);
    if (signedIn) {
      claimClassic(seal).then(setClaim, (e) => setClaim({ status: "error", message: e instanceof Error ? e.message : "Claim failed" }));
    } else {
      addReward(`${seal.label} · Classic Call (practice)`, score(seal.move).total);
    }
    haptic(score(seal.move).exact ? "success" : "medium");
    playRevealSound(score(seal.move).total > 0);
  }

  function getSharePayload() {
    if (!seal || !sc) return { text: "", url: "" };
    const f = fixtureOf(seal.round, fixtures);
    const resultType = sc.exact ? "exact" : sc.result ? "correct" : "wrong";
    const hrs = Math.max(1, Math.round((Date.parse(f.kickoff) - seal.sealedAt) / 3_600_000));
    const lead = Number.isFinite(hrs) && hrs > 0 ? `${hrs}h before kickoff` : "before kickoff";
    const is2x = seal.move.split("|").includes("2X");
    const qs = new URLSearchParams({
      home: f.home, away: f.away, h: String(sc.h), a: String(sc.a), result: resultType, lead,
      ...(is2x ? { banker: "1" } : {}),
      ...(seal.height ? { block: String(seal.height) } : {}),
    });
    const ogUrl = `${location.origin}/share?${qs}`;
    const text = sc.exact
      ? `Told you so! I called ${f.home} ${sc.h}–${sc.a} ${f.away} EXACTLY (${lead}) on Called It 🎯 Timestamped on Bitcoin. Can you beat me?`
      : sc.result
      ? `I called the right result for ${f.home} vs ${f.away} (${lead}) on Called It ⚡`
      : `I sealed my call for ${f.home} vs ${f.away} ${lead} on Called It. Fair play guaranteed.`;
    return { text, url: ogUrl };
  }

  function share() {
    const { text, url } = getSharePayload();
    if (!text) return;
    openShare({ title: "Share your card", text, url });
  }

  function shareX() {
    const { text, url } = getSharePayload();
    if (!text) return;
    const xUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
    window.open(xUrl, "_blank", "noopener,noreferrer");
  }

  function shareTG() {
    const { text, url } = getSharePayload();
    if (!text) return;
    shareToTelegram(text, url);
  }

  const win = !!sc && sc.total > 0;
  const confettiCount = sc?.exact ? 28 : win ? 16 : 0;

  return (
    <main className="screen">
      {open && confettiCount > 0 && Array.from({ length: confettiCount }, (_, i) => (
        <span key={i} className="pop" style={{ position: "absolute", left: (((i * 61) % 360) / 3.9 + 2) + "%", top: ((i * 43) % 200) + 50, width: 6 + (i % 4) * 3, height: 14 + (i % 3) * 4, borderRadius: 3, background: COLS[i % 6], border: "1.5px solid #111", transform: `rotate(${(i * 53) % 180}deg)`, animationDelay: i * 20 + "ms" }} />
      ))}
      <TopBar eyebrow="Full time · demo result" title={`${fixtureOf(seal?.round).home} ${FINAL.home} – ${FINAL.away} ${fixtureOf(seal?.round).away}`} />
      {!seal ? (
        <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16, padding: 30, textAlign: "center" }}>
          <Img n="seal" size={120} /><div className="display" style={{ fontSize: 28 }}>Nothing sealed yet</div>
          <Link href="/seal" className="btn btn-primary" style={{ width: "100%" }}>Seal a call first</Link>
        </div>
      ) : (
        <>
          <div style={{ display: "flex", justifyContent: "center", paddingTop: 18, position: "relative" }}>
            <button onClick={flip} aria-label="Reveal your call" style={{ background: "transparent", border: 0, padding: 0 }}>
              <Flip on={open} w={300} h={330}
                front={<div style={{ width: "100%", height: "100%", position: "relative", borderRadius: 28, overflow: "hidden", border: "3px solid #111", boxShadow: "6px 6px 0 var(--text)" }}><CardBack radius={0} /><span className="display" style={{ position: "absolute", left: 0, right: 0, bottom: 22, fontSize: 18, color: "#111" }}><span style={{ background: "var(--paper)", border: "2px solid #111", borderRadius: 12, padding: "6px 12px" }}>Tap to reveal</span></span></div>}
                back={<div style={{ width: "100%", height: "100%", borderRadius: 28, background: win ? "var(--lime)" : "var(--pink)", color: "#111", border: "3px solid #111", boxShadow: "6px 6px 0 var(--text)", padding: 22, display: "flex", flexDirection: "column", gap: 10, textAlign: "left" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}><span className="display" style={{ fontSize: 32 }}>{sc?.exact ? "CALLED IT!" : win ? "NICE CALL!" : "MISSED IT"}</span><Img n="seal" size={54} style={{ transform: "rotate(-10deg)" }} /></div>
                  <div className="display" style={{ fontSize: 76, letterSpacing: -2 }}>{sc?.h} – {sc?.a}</div>
                  <span className="chip" style={{ alignSelf: "flex-start", background: "#111", color: win ? "var(--lime)" : "var(--pink)", border: 0 }}>{sc?.exact ? "EXACT SCORE" : sc?.result ? "RIGHT RESULT" : "WRONG RESULT"}</span>
                  <div style={{ flex: 1 }} />
                  <div style={{ borderTop: "2px dashed rgba(17,17,17,.4)", paddingTop: 10, fontSize: 12, fontWeight: 800, display: "flex", justifyContent: "space-between" }}>
                    <span>{check?.hashOk ? "✓ SEAL VERIFIED" : "✗ SEAL MISMATCH"}</span><span>{check?.anchored ? "✓ STAMPED & LOCKED" : "STAMPING…"}</span>
                  </div>
                </div>} />
            </button>
          </div>
          <div className="paper" style={{ margin: "22px 20px 0", borderRadius: 22, border: 0, padding: "14px 16px", display: "flex", flexDirection: "column", gap: 8, opacity: open ? 1 : 0, transform: open ? "none" : "translateY(20px)", transition: "opacity 400ms 500ms, transform 400ms 500ms" }}>
            {sc?.lines.map((l) => <div key={l.label} style={{ display: "flex", justifyContent: "space-between", fontSize: 14, fontWeight: 600 }}><span>{l.label}</span><b>+{l.v}</b></div>)}
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14, fontWeight: 600 }}><span>Early bird</span><b>x2</b></div>
            {claim && claim.status === "scored" && claim.streak_mult && claim.streak_mult > 1 && (
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14, fontWeight: 700, color: "#c66200" }}>
                <span>Streak bonus ({claim.streak}-day)</span>
                <b>x{claim.streak_mult}</b>
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderTop: "2px solid #111", paddingTop: 8 }}><b>Total</b><span className="display" style={{ fontSize: 28 }}>+{claim && claim.status === "scored" && claim.points ? claim.points : sc?.total}</span></div>

            {revealStats && open && (
              <div style={{ borderTop: "2px dashed #c9bfa6", paddingTop: 8, display: "flex", gap: 12, flexWrap: "wrap", fontSize: 12, fontWeight: 700, color: "#4a4436" }}>
                {revealStats.total_seals > 0 && <span>{revealStats.total_seals} players sealed</span>}
                {revealStats.exact_scores > 0 && <span>{revealStats.exact_scores} got the exact score</span>}
                {revealStats.your_percentile != null && <span style={{ color: "#111", fontWeight: 800 }}>Top {revealStats.your_percentile}%</span>}
              </div>
            )}

            <div role="status" style={{ fontSize: 12, fontWeight: 700, color: "#4a4436", lineHeight: 1.45, borderTop: "2px dashed #c9bfa6", paddingTop: 8 }}>
              {signedIn ? (
                !claim ? "Checking your seal with the server…"
                  : claim.status === "scored" ? `✓ Ranked: the server checked your seal against the official ${claim.final} result and awarded +${claim.points} points.`
                  : claim.message ?? "Could not claim ranked points."
              ) : cloudReady ? (
                <>These are practice points (demo result). <button onClick={signInWithGoogle} style={{ background: "none", border: 0, padding: 0, font: "inherit", fontWeight: 800, textDecoration: "underline", color: "#111" }}>Sign in</button> before kickoff to earn ranked points scored by the server.</>
              ) : "These are practice points against a demo result."}
            </div>
          </div>
          <div style={{ padding: "14px 20px 24px", display: "flex", flexDirection: "column", gap: 10 }}>
            {open && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <button
                  onClick={shareX}
                  className="btn"
                  style={{
                    background: "#000",
                    color: "#fff",
                    border: "2px solid #111",
                    fontWeight: 800,
                    fontSize: 13,
                    minHeight: 44,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 6,
                  }}
                >
                  𝕏 Share on X
                </button>
                <button
                  onClick={shareTG}
                  className="btn"
                  style={{
                    background: "#229ED9",
                    color: "#fff",
                    border: "2px solid #111",
                    fontWeight: 800,
                    fontSize: 13,
                    minHeight: 44,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 6,
                  }}
                >
                  ✈️ Telegram
                </button>
              </div>
            )}
            <div style={{ display: "flex", gap: 10 }}>
              <Link href="/vault" className="btn btn-quiet" style={{ width: 110, minHeight: 54 }}>Proof</Link>
              <button className="btn btn-primary" style={{ flex: 1, minHeight: 54, fontSize: 16, boxShadow: "0 4px 0 var(--text)" }} onClick={share}>
                Share Flex Card
              </button>
            </div>
          </div>
        </>
      )}
    </main>
  );
}
