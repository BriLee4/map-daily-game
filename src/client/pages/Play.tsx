import { useEffect, useMemo, useRef, useState } from "react";
import type { Position } from "../../shared/geo";
import { AVATARS, LIMITS, type PublicState, type RecapRound, type YouState } from "../../shared/protocol";
import { CountryFacts } from "../components/CountryFacts";
import { ConnBadge, CountUp, fmt, km, Leaderboard, ordinal, Timer } from "../components/bits";
import { Globe, type GlobeResultLine } from "../components/Globe";
import { SoundButton } from "../components/SoundButton";
import { lastAvatar, lastName, playerKey, rememberAvatar, rememberName } from "../lib/identity";
import { navigate } from "../lib/router";
import { useSound, useTick } from "../lib/sound";
import { useParty, useRoundClock } from "../lib/useParty";

export function Play({ code }: { code: string }) {
  const [exists, setExists] = useState<boolean | null>(null);
  useEffect(() => {
    fetch(`/api/party/${code}`).then((r) => setExists(r.ok)).catch(() => setExists(false));
  }, [code]);

  if (exists === null) return <Center>Finding game {code}…</Center>;
  if (!exists)
    return (
      <Center>
        <h2>No game with code {code}</h2>
        <p>Check the code on the board and try again.</p>
        <button className="btn" onClick={() => navigate("/")}>Back</button>
      </Center>
    );
  return <PlayInner code={code} />;
}

function PlayInner({ code }: { code: string }) {
  const conn = useParty(`/api/party/${code}/ws?k=${encodeURIComponent(playerKey())}`);
  const { state, you, send } = conn;
  const { seconds, total, paused } = useRoundClock(state, conn.clockOffset);
  // optimistic pin so taps feel instant
  const [localPin, setLocalPin] = useState<Position | null>(null);
  // ...but the server's pin wins whenever guessing opens or stops, in case the last tap arrived too late
  useEffect(() => setLocalPin(null), [state?.roundIndex, state?.phase, paused]);

  const results: GlobeResultLine[] = useMemo(
    () => (you?.last && you.guess ? [{ guess: you.guess, nearest: you.last.nearest, score: you.last.score, mine: true, avatar: you.avatar }] : []),
    [you?.last, you?.guess, you?.avatar],
  );

  const sound = useSound("student");
  const phaseNow = state?.phase;
  useTick(sound, seconds, phaseNow === "question" && !paused);
  const lastPhase = useRef(phaseNow);
  useEffect(() => {
    const before = lastPhase.current;
    lastPhase.current = phaseNow;
    if (!before || before === phaseNow) return; // just opened the page
    if (phaseNow === "reveal") sound.play({ name: "reveal", score: you?.last?.score ?? 0 });
    if (phaseNow === "final" && state!.roundIndex >= 0) sound.play({ name: "finish" });
  }, [phaseNow]);

  if (conn.fatal) return <Center><h2>{conn.fatal}</h2><button className="btn" onClick={() => navigate("/")}>Home</button></Center>;
  if (conn.needName) return <NameForm onSubmit={(name, avatar) => send({ t: "join", name, avatar })} error={conn.error} />;
  if (!state || !you) return <Center>Connecting…</Center>;

  const phase = state.phase;
  const canGuess = phase === "question" && !you.locked && !paused && seconds > 0 && conn.status === "open";
  const pin = localPin ?? you.guess;
  const lock = () => {
    if (!canGuess || !pin) return;
    send({ t: "lock" });
    sound.play({ name: "lock" });
  };

  if (phase === "lobby")
    return (
      <Center>
        <ConnBadge status={conn.status} />
        <p className="eyebrow">You're in!</p>
        <div className="big-avatar" aria-hidden="true">{you.avatar}</div>
        <h1 className="big-name">{you.name}</h1>
        <p>Waiting for your teacher to start…</p>
        <p className="muted">{state.players.length} player{state.players.length === 1 ? "" : "s"} joined</p>
        <SoundButton sound={sound} />
      </Center>
    );

  if (phase === "final" && state.roundIndex < 0)
    return <Center><h2>Your teacher closed this game</h2><p>No rounds were played.</p><button className="btn" onClick={() => navigate("/")}>Home</button></Center>;

  if (phase === "final") {
    return (
      <div className="page final-student">
        <p className="eyebrow">Game over</p>
        <h1>You finished {ordinal(you.rank)}</h1>
        <p className="big-score">{fmt(you.score)} pts</p>
        {you.recap && you.recap.length > 0 && <Recap rounds={you.recap} />}
        <h2>Top of the class</h2>
        <Leaderboard players={state.players} highlightId={you.id} limit={5} />
        <button className="btn" onClick={() => navigate("/")}>Done</button>
      </div>
    );
  }

  return (
    <div className="play">
      <ConnBadge status={conn.status} />
      <header className="play-bar">
        <div className="bar-left"><div className="round">Round {state.roundIndex + 1}/{state.totalRounds}</div></div>
        <div className="prompt">
          <span className="find">Find</span> <strong>{state.country?.name}</strong>
        </div>
        <div className="bar-right">
          {phase === "question"
            ? <Timer seconds={seconds} total={total} paused={paused} />
            : <div className="score-chip" title="Points so far"><CountUp value={you.score} from={you.score - (you.last?.score ?? 0)} /></div>}
          <SoundButton sound={sound} />
        </div>
      </header>
      <p className="sr-only" role="status">{announcement(state, you)}</p>

      <Globe
        className="play-globe"
        onPick={canGuess ? (p) => { setLocalPin(p); send({ t: "guess", lng: p[0], lat: p[1] }); sound.play({ name: "pin" }); } : undefined}
        pin={phase === "reveal" ? null : pin}
        pinAvatar={you.avatar}
        heat={phase === "heatmap" || phase === "reveal" ? state.heat : null}
        answerId={state.reveal?.countryId}
        results={results}
        focus={phase === "heatmap" ? state.heat : phase === "reveal" && you.guess ? [you.guess] : null}
        resetKey={phase === "question" ? state.roundIndex : undefined}
        startRegion={state.region}
        submit={{ key: "l", does: "locks it in", run: lock }}
      />

      {paused && <p className="paused-banner" role="status">Paused</p>}

      <footer className="play-foot">
        {paused && (
          <p className="hint">
            Your teacher paused the game. {you.locked ? "Your guess is locked in." : you.guess ? "Your pin is saved, and you can still move it afterwards." : "You can drop your pin when it starts again."}
          </p>
        )}
        {phase === "question" && !paused && state.skippedRounds.includes(state.roundIndex - 1) && !pin && (
          <p className="muted skip-note">Your teacher skipped the last round, so nobody scored on it.</p>
        )}
        {phase === "question" && !paused && !you.locked && (
          pin ? (
            <button className="btn btn-primary btn-lg" onClick={lock}>Lock in guess</button>
          ) : (
            <p className="hint">Tap the globe to drop your pin</p>
          )
        )}
        {phase === "question" && !paused && you.locked && <p className="hint">Locked in! Waiting for the others…</p>}
        {phase === "heatmap" && <p className="hint">{you.guess ? "Here's where everyone guessed. Waiting for the reveal…" : "Time's up! Here's where everyone guessed."}</p>}
        {phase === "reveal" && (
          <>
            <div className="result-card">
              {you.last ? (
                <>
                  <strong>{km(you.last.km)}</strong>
                  <span>+<CountUp value={you.last.score} /> pts</span>
                </>
              ) : (
                <strong>No guess this round</strong>
              )}
              <span className="muted">You're {ordinal(you.rank)} · {fmt(you.score)} total</span>
            </div>
            {state.reveal && <CountryFacts id={state.reveal.countryId} />}
          </>
        )}
      </footer>
    </div>
  );
}

/** What a screen reader says as the round moves on. */
function announcement(state: PublicState, you: YouState): string {
  const { phase, country } = state;
  if (phase === "question") return you.locked ? "Locked in. Waiting for the others." : `Round ${state.roundIndex + 1} of ${state.totalRounds}. Find ${country?.name}.`;
  if (phase === "heatmap") return "Guessing is over. Waiting for the reveal.";
  if (!you.last) return `${country?.name}. No guess this round.`;
  return `${country?.name}: ${km(you.last.km)}. ${fmt(you.last.score)} points. You're ${ordinal(you.rank)}.`;
}

/** The student's own rounds. */
function Recap({ rounds }: { rounds: RecapRound[] }) {
  return (
    <>
      <h2>Your rounds</h2>
      <ol className="my-rounds">
        {rounds.map((r) => (
          <li key={r.round} className={r.skipped ? "skipped" : ""}>
            <span className="rank">{r.round}</span>
            <strong>{r.country}</strong>
            <span className="muted">{r.skipped ? "Skipped" : r.km === null ? "No guess" : km(r.km)}</span>
            <span className="score">{r.skipped ? "" : `${fmt(r.score)} pts`}</span>
          </li>
        ))}
      </ol>
    </>
  );
}

function NameForm({ onSubmit, error }: { onSubmit: (name: string, avatar: string) => void; error: string | null }) {
  const [name, setName] = useState(lastName());
  const [avatar, setAvatar] = useState<string>(() => {
    const saved = lastAvatar();
    return saved && (AVATARS as readonly string[]).includes(saved) ? saved : AVATARS[Math.floor(Math.random() * AVATARS.length)];
  });
  return (
    <Center>
      <form
        className="card name-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          rememberName(name.trim());
          rememberAvatar(avatar);
          onSubmit(name.trim(), avatar);
        }}
      >
        <h2>Pick a nickname</h2>
        <p className="muted">Use your first name or a fun nickname, not your full name.</p>
        <input
          autoFocus
          value={name}
          maxLength={LIMITS.maxNameLength}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nickname"
          aria-label="Nickname"
        />
        <fieldset className="avatar-pick">
          <legend>Pick your icon</legend>
          <div className="avatar-grid" role="radiogroup" aria-label="Pick your icon">
            {AVATARS.map((a) => (
              <button
                key={a} type="button" role="radio" aria-checked={a === avatar}
                className={a === avatar ? "on" : ""} onClick={() => setAvatar(a)}
              >{a}</button>
            ))}
          </div>
        </fieldset>
        {error && <p className="error">{error}</p>}
        <button className="btn btn-primary btn-lg" type="submit">Join</button>
      </form>
    </Center>
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return <div className="center-page">{children}</div>;
}
