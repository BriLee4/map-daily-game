import QRCode from "qrcode";
import { useEffect, useMemo, useRef, useState } from "react";
import { LIMITS, type PublicPlayer } from "../../shared/protocol";
import { ConnBadge, fmt, FollowUpButton, Leaderboard, rankPlayers, Timer } from "../components/bits";
import { Confetti } from "../components/Confetti";
import { ClassReport } from "../components/ClassReport";
import { useConfirm } from "../components/ConfirmDialog";
import { CountryFacts } from "../components/CountryFacts";
import { Globe, type GlobeResultLine } from "../components/Globe";
import { SoundButton } from "../components/SoundButton";
import { getCountry } from "../lib/countries";
import { navigate } from "../lib/router";
import { useSound, useTick } from "../lib/sound";
import { useParty, useRoundClock } from "../lib/useParty";

/** The teacher's screen — designed to be projected for the class. */
export function HostParty({ code }: { code: string }) {
  const conn = useParty(`/api/host/party/${code}/ws`);
  const { state, send } = conn;
  const { seconds, total, paused } = useRoundClock(state, conn.clockOffset);
  const [ask, confirmDialog] = useConfirm(state?.phase === "question" ? state.roundIndex : null);
  const joinUrl = `${location.origin}/join/${code}`;
  const [qr, setQr] = useState<string | null>(null);
  useEffect(() => {
    QRCode.toDataURL(joinUrl, { margin: 1, width: 360 }).then(setQr);
  }, [joinUrl]);

  const results: GlobeResultLine[] = useMemo(
    () => state?.reveal?.results.map((r) => ({ guess: r.guess, score: r.score, avatar: r.avatar })) ?? [],
    [state?.reveal],
  );
  const roundScores = useMemo(
    () => new Map(state?.reveal?.results.map((r) => [r.playerId, r.score]) ?? []),
    [state?.reveal],
  );

  // Errors (such as "a round can be at most 10 minutes long") show for a few seconds.
  const { error, clearError } = conn;
  useEffect(() => {
    if (!error) return;
    const id = setTimeout(clearError, 5000);
    return () => clearTimeout(id);
  }, [error, clearError]);
  // Called off in the lobby: nothing to show, and the server has already dropped it from the history.
  const cancelled = state?.phase === "final" && state.roundIndex < 0;
  useEffect(() => {
    if (cancelled) navigate("/host", true);
  }, [cancelled]);

  const sound = useSound("projector");
  const phaseNow = cancelled ? undefined : state?.phase;
  useTick(sound, seconds, phaseNow === "question" && !paused);
  const lastPhase = useRef(phaseNow);
  useEffect(() => {
    const before = lastPhase.current;
    lastPhase.current = phaseNow;
    if (!before || before === phaseNow) return; // just opened the page
    // the class's average decides how the reveal sounds
    if (phaseNow === "reveal") sound.play({ name: "reveal", score: results.reduce((s, r) => s + r.score, 0) / (results.length || 1) });
    if (phaseNow === "final") sound.play({ name: "finish" });
  }, [phaseNow]);

  if (!state || cancelled)
    return (
      <div className="center-page">
        <ConnBadge status={conn.status} />
        {conn.fatal ? <p>{conn.fatal}</p> : conn.status === "reconnecting" ? <p>Can't connect to game {code}. Is it yours, and still open?</p> : <p>Connecting…</p>}
        <button className="btn" onClick={() => navigate("/host")}>Back to dashboard</button>
      </div>
    );

  const phase = state.phase;
  const answered = state.players.filter((p) => p.answered).length;
  const locked = state.players.filter((p) => p.locked).length;
  const host = location.host;
  const confirmEnd = () =>
    ask({ title: "End the game now?", body: "Scores so far are saved, and everyone sees the final results.", action: "End game", onConfirm: () => send({ t: "finish" }) });
  const confirmCancel = () =>
    ask({ title: "Cancel this game?", body: "The join code stops working. Nothing is saved.", action: "Cancel game", onConfirm: () => send({ t: "finish" }) });
  const confirmKick = (p: PublicPlayer) =>
    ask({ title: `Remove ${p.name}?`, body: "They can't rejoin this game from the same device.", action: "Remove", onConfirm: () => send({ t: "kick", playerId: p.id }) });
  const confirmSkip = () =>
    ask({
      title: `Skip ${state.country?.name}?`,
      body: `Nobody scores on this one. ${state.roundIndex + 1 >= state.totalRounds ? "It's the last round, so the game ends." : "The next round starts right away."}`,
      action: "Skip it",
      while: state.roundIndex,
      onConfirm: () => send({ t: "skip", roundIndex: state.roundIndex }),
    });
  const overlays = (
    <>
      <ConnBadge status={conn.status} />
      {error && <p className="host-error" role="alert">{error}</p>}
      {confirmDialog}
    </>
  );

  if (phase === "lobby")
    return (
      <div className="host-lobby">
        {overlays}
        <div className="join-panel">
          <p className="eyebrow">Join at <strong>{host}</strong></p>
          <div className="code" aria-label={`Game code ${code.split("").join(" ")}`}>{code}</div>
          {qr && <img className="qr" src={qr} alt={`QR code for ${joinUrl}`} />}
        </div>
        <div className="lobby-side">
          <div className="lobby-head">
            <h2>{state.players.length} player{state.players.length === 1 ? "" : "s"}</h2>
            <label className="toggle">
              <input type="checkbox" checked={state.locked} onChange={(e) => send({ t: "setLocked", locked: e.target.checked })} />
              Lock room
            </label>
          </div>
          <ul className="chips">
            {state.players.map((p) => (
              <li key={p.id} className={p.connected ? "" : "offline"}>
                <span className="avatar" aria-hidden="true">{p.avatar}</span> {p.name}
                <button className="icon-btn" aria-label={`Remove ${p.name}`} onClick={() => confirmKick(p)}>×</button>
              </li>
            ))}
            {state.players.length === 0 && <li className="muted placeholder">Waiting for students…</li>}
          </ul>
          <p className="muted">{state.totalRounds} round{state.totalRounds === 1 ? "" : "s"} · {state.timerSeconds}s each{state.region && ` · ${state.region}`}</p>
          <button className="btn btn-primary btn-xl" onClick={() => send({ t: "start" })} disabled={state.players.length === 0}>
            Start game
          </button>
          <div className="row-actions">
            <button className="btn btn-sm btn-ghost" onClick={() => navigate("/host")}>Back to dashboard</button>
            <button className="btn btn-sm btn-ghost" onClick={confirmCancel}>Cancel game</button>
            <SoundButton sound={sound} />
          </div>
        </div>
      </div>
    );

  if (phase === "final") {
    const ranked = rankPlayers(state.players);
    const podium = ranked.slice(0, 3);
    return (
      <div className="host-final">
        <Confetti />
        <h1>Final results</h1>
        <div className="podium">
          {[podium[1], podium[0], podium[2]].map((r, i) =>
            r ? (
              <div key={r.p.id} className={`step step-${r.rank}`} style={{ order: i, animationDelay: `${[0.4, 0.8, 0][i]}s` }}>
                <div className="pavatar" aria-hidden="true">{r.p.avatar}</div>
                <div className="pname">{r.p.name}</div>
                <div className="pscore">{fmt(r.p.score)}</div>
                <div className="block">{r.rank}</div>
              </div>
            ) : <div key={i} className="step empty" />,
          )}
        </div>
        <div className="final-detail">
          <Leaderboard players={state.players} />
          {state.report && <ClassReport report={state.report} onReplay={(ids) => navigate(`/host?countries=${ids.join(",")}`)} />}
        </div>
        <div className="row-actions center">
          <button className="btn" onClick={() => navigate("/host")}>Back to dashboard</button>
          <SoundButton sound={sound} />
        </div>
      </div>
    );
  }

  const byName = [...state.players].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const answer = state.reveal ? getCountry(state.reveal.countryId) : undefined;
  return (
    <div className="host-game">
      {overlays}
      <header className="host-bar">
        <div className="round">Round {state.roundIndex + 1}/{state.totalRounds}</div>
        <div className={`prompt ${(state.country?.name.length ?? 0) > 14 ? "long" : ""}`}>
          <span className="find">Find</span> <strong>{state.country?.name}</strong>
        </div>
        <div className="bar-right">
          {phase === "question" && <Timer seconds={seconds} total={total} paused={paused} />}
          <span className="code-small">{code}</span>
          <SoundButton sound={sound} />
        </div>
      </header>

      <div className="host-main">
        <Globe
          className="host-globe"
          heat={phase === "heatmap" || phase === "reveal" ? state.heat : null}
          answerId={state.reveal?.countryId}
          results={phase === "reveal" ? results : undefined}
          focus={phase === "heatmap" || phase === "reveal" ? state.heat : null}
          resetKey={phase === "question" ? state.roundIndex : undefined}
          startRegion={state.region}
        />
        {paused && <p className="paused-banner" role="status">Paused</p>}
        <aside className="host-side">
          {phase === "question" && (
            <>
              <div className="stat"><span className="n">{answered}</span>/{state.players.length} pinned · {locked} locked in</div>
              {state.skippedRounds.includes(state.roundIndex - 1) && <p className="muted skip-note">The last round was skipped, so nobody scored.</p>}
              <div className="side-scroll" tabIndex={0} role="region" aria-label="Players">
                <ul className="chips small">
                  {byName.map((p) => (
                    <li key={p.id} className={`${p.locked ? "done" : p.answered ? "pinned" : ""} ${p.connected ? "" : "offline"}`}>
                      {p.name}
                      <button className="icon-btn" aria-label={`Remove ${p.name}`} onClick={() => confirmKick(p)}>×</button>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="round-controls">
                {paused
                  ? <button className="btn btn-primary" onClick={() => send({ t: "resume" })}>Resume</button>
                  : <button className="btn" onClick={() => send({ t: "pause" })}>Pause</button>}
                <button className="btn" onClick={() => send({ t: "addTime" })} aria-label={`Add ${LIMITS.addSeconds} seconds`}>+{LIMITS.addSeconds} sec</button>
                <button className="btn" onClick={() => send({ t: "endRound" })}>End round now</button>
                <button className="btn" onClick={confirmSkip}>Skip</button>
              </div>
            </>
          )}
          {phase === "heatmap" && (
            <>
              <h2>Where did we guess?</h2>
              <p className="muted">{state.heat?.length ?? 0} {state.heat?.length === 1 ? "guess" : "guesses"}. Discuss, then reveal the answer.</p>
              <button className="btn btn-primary btn-xl" onClick={() => send({ t: "reveal" })}>Reveal answer</button>
            </>
          )}
          {phase === "reveal" && (
            <>
              <h2>It's {answer?.properties.name ?? state.country?.name}!</h2>
              {state.reveal && <CountryFacts id={state.reveal.countryId} />}
              <div className="side-scroll" tabIndex={0} role="region" aria-label="Leaderboard">
                <Leaderboard players={state.players} roundScores={roundScores} />
              </div>
              <FollowUpButton className="btn btn-primary btn-xl" onClick={() => send({ t: "next" })}>
                {state.roundIndex + 1 >= state.totalRounds ? "Final results" : "Next round"}
              </FollowUpButton>
            </>
          )}
          <button className="btn btn-ghost" onClick={confirmEnd}>End game</button>
        </aside>
      </div>
    </div>
  );
}
