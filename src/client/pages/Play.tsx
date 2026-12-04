import { useEffect, useMemo, useRef, useState } from "react";
import { MAX_SCORE, type Position } from "../../shared/geo";
import { AVATARS, LIMITS } from "../../shared/protocol";
import { ConnBadge, fmt, km, Leaderboard, ordinal, TimeBar, Timer } from "../components/bits";
import { Globe, type GlobeResultLine } from "../components/Globe";
import { forgetIdentity, lastAvatar, lastName, playerKey, rememberAvatar, rememberName } from "../lib/identity";
import { navigate } from "../lib/router";
import { useCountdown, useParty } from "../lib/useParty";
import { enterFullscreen, fullscreenSupported } from "../lib/lockdown";
import { QuizPlay } from "./QuizPlay";

export function Play({ code }: { code: string }) {
  const [found, setFound] = useState<"looking" | "missing" | "ended" | "offline" | "ok">("looking");
  useEffect(() => {
    fetch(`/api/party/${code}`)
      .then(async (r) => {
        if (!r.ok) return setFound(r.status === 404 ? "missing" : "offline");
        const info = (await r.json()) as { phase?: string };
        setFound(info.phase === "final" ? "ended" : "ok");
      })
      .catch(() => setFound("offline"));
  }, [code]);

  const back = () => navigate(`/?code=${code}`);
  if (found === "looking") return <Center>Finding game {code}…</Center>;
  if (found === "missing")
    return (
      <Center>
        <h2>No game with code {code}</h2>
        <p>Check the code on the board. Codes only work while the game is open.</p>
        <button className="btn" onClick={back}>Fix the code</button>
      </Center>
    );
  if (found === "ended")
    return (
      <Center>
        <h2>Game {code} has ended</h2>
        <p>Ask your teacher for the code of the next game.</p>
        <button className="btn" onClick={() => navigate("/")}>Home</button>
      </Center>
    );
  if (found === "offline")
    return (
      <Center>
        <h2>Can't reach the game</h2>
        <p>Check your Wi-Fi, then try again.</p>
        <button className="btn btn-primary" onClick={() => location.reload()}>Try again</button>
      </Center>
    );
  return <PlayInner code={code} />;
}

function PlayInner({ code }: { code: string }) {
  const conn = useParty(`/api/party/${code}/ws?k=${encodeURIComponent(playerKey())}`);
  const { state, you, send } = conn;
  const seconds = useCountdown(state?.endsAt ?? null, conn.clockOffset);
  // optimistic pin so taps feel instant
  const [localPin, setLocalPin] = useState<Position | null>(null);
  useEffect(() => setLocalPin(null), [state?.roundIndex, state?.phase]);

  const results: GlobeResultLine[] = useMemo(
    () => (you?.last && you.guess ? [{ guess: you.guess, nearest: you.last.nearest, score: you.last.score, mine: true, avatar: you.avatar }] : []),
    [you?.last, you?.guess, you?.avatar],
  );

  if (conn.fatal) return <Center><h2>{conn.fatal}</h2><button className="btn" onClick={() => navigate("/")}>Home</button></Center>;
  if (conn.needName) return <NameForm onSubmit={(name, avatar) => send({ t: "join", name, avatar })} error={conn.error} />;
  if (!state || !you) return <Center>Connecting…</Center>;

  const phase = state.phase;
  if (phase === "quiz") return <QuizPlay conn={conn} you={you} lockdown={state.lockdown} />;
  const canGuess = phase === "question" && !you.locked && seconds > 0;
  const pin = localPin ?? you.guess;
  // shown on the globe straight away, confirmed once the server echoes it back
  const pinPending = !!localPin && !(you.guess && you.guess[0] === round4(localPin[0]) && you.guess[1] === round4(localPin[1]));
  const offline = conn.status !== "open";
  const announcement = announce(phase, state.country?.name, you, !!pin, state.players.length);

  if (phase === "lobby")
    return (
      <Center>
        <ConnBadge status={conn.status} />
        <div className="big-avatar" aria-hidden="true">{you.avatar}</div>
        <h1 className="big-name">{you.name}</h1>
        <p>You're in! Waiting for your teacher to start{state.format === "quiz" ? " the quiz" : ""}…</p>
        {state.format === "quiz" && (
          <p className="muted quiz-howto">Go at your own pace: click each country on the globe, then submit. Faster right answers score more.</p>
        )}
        {state.lockdown && (
          <div className="lockdown-lobby">
            <p><strong>Lockdown quiz:</strong> stay in full screen on this tab. Your teacher sees if you leave.</p>
            {fullscreenSupported() && <button className="btn btn-primary" onClick={enterFullscreen}>Go full screen now</button>}
          </div>
        )}
        <p className="muted">{state.players.length} player{state.players.length === 1 ? "" : "s"} joined</p>
        {state.format !== "quiz" && (
          <section className="how-to" aria-labelledby="how-to-title">
            <h2 id="how-to-title">How to play</h2>
            <ol>
              <li>Find the country on the globe. Drag to turn it; pinch or scroll to zoom.</li>
              <li>Tap to drop your pin. You can move it until time runs out.</li>
              <li>Inside the border scores {fmt(MAX_SCORE)}. The closer you get, the more points.</li>
            </ol>
            <p>Between rounds, watch the board for everyone's guesses and the answer.</p>
          </section>
        )}
        <button
          className="btn btn-ghost btn-sm"
          onClick={() => {
            forgetIdentity();
            location.reload();
          }}
        >
          Not {you.name}? Join as someone else
        </button>
      </Center>
    );

  if (phase === "final") {
    return (
      <div className="page final-student">
        <div className={`medal ${you.rank <= 3 ? `medal-${you.rank}` : ""}`}>
          <span className="medal-rank" aria-hidden="true">{ordinal(you.rank)}</span>
          <span className="medal-avatar" aria-hidden="true">{you.avatar}</span>
        </div>
        <h1>You finished {ordinal(you.rank)} of {state.players.length}</h1>
        <p className="big-score">{fmt(you.score)} pts</p>
        {you.quiz && <p className="muted">{you.quiz.correct} / {you.quiz.total} correct</p>}
        {you.history && you.history.length > 0 && <Recap rounds={you.history} />}
        <h2 className="final-board-title">Top of the class</h2>
        <Leaderboard players={state.players} highlightId={you.id} limit={5} />
        <button className="btn" onClick={() => navigate("/")}>Done</button>
      </div>
    );
  }

  return (
    <div className="play">
      <header className="play-bar">
        <div className="round">Round {state.roundIndex + 1}/{state.totalRounds}</div>
        <div className="prompt">
          {phase === "reveal" ? (
            <><span className="find">It's</span> <strong>{state.country?.name}</strong><strong>!</strong></>
          ) : (
            <><span className="find">Find</span> <strong>{state.country?.name}</strong></>
          )}
        </div>
        {phase === "question" ? <Timer seconds={seconds} total={state.timerSeconds} /> : <div className="score-chip">{fmt(you.score)} pts</div>}
        {phase === "question" && <TimeBar seconds={seconds} total={state.timerSeconds} />}
      </header>

      <Globe
        className="play-globe"
        onPick={canGuess ? (p) => { setLocalPin(p); send({ t: "guess", lng: p[0], lat: p[1] }); } : undefined}
        pin={phase === "reveal" ? null : pin}
        pinAvatar={you.avatar}
        pinPending={pinPending}
        heat={phase === "heatmap" || phase === "reveal" ? state.heat : null}
        answerId={state.reveal?.countryId}
        results={results}
        focus={phase === "heatmap" ? state.heat : phase === "reveal" && you.guess ? [you.guess] : null}
        resetKey={phase === "question" ? state.roundIndex : undefined}
      />

      <footer className="play-foot">
        <p className="sr-only" aria-live="polite">{announcement}</p>
        <ConnBadge status={conn.status} inline />
        {conn.error && <p className="error">{conn.error}</p>}
        {phase === "question" && offline && pin && !you.locked && (
          <p className="hint">Reconnecting… your pin will be sent as soon as you're back online.</p>
        )}
        {phase === "question" && !you.locked && (
          pin ? (
            <>
              <button className="btn btn-primary btn-lg" onClick={() => send({ t: "lock" })}>Lock in guess</button>
              <p className="foot-note">Your pin counts even if you don't lock in. Locking in means you're done.</p>
            </>
          ) : (
            <p className="hint">Tap the globe to drop your pin</p>
          )
        )}
        {phase === "question" && you.locked && <p className="hint">Locked in! Waiting for the others…</p>}
        {phase === "heatmap" && (
          <p className="hint">
            {you.guess
              ? you.locked
                ? "Here's where everyone guessed. Watch the board for the answer…"
                : "Round over. Your pin counted! Here's where everyone guessed…"
              : "Round over. You didn't drop a pin this time. Here's where everyone guessed…"}
          </p>
        )}
        {phase === "reveal" && (
          <div className="result-card">
            {you.last ? (
              <>
                {you.last.km === 0 ? <strong className="stamp">Inside!</strong> : <strong>{km(you.last.km)}</strong>}
                <span>+{fmt(you.last.score)} <span className="muted">of {fmt(MAX_SCORE)} pts</span></span>
              </>
            ) : (
              <strong>No guess this round</strong>
            )}
            <span className="muted">You're {ordinal(you.rank)} of {state.players.length} · {fmt(you.score)} pts total</span>
          </div>
        )}
      </footer>
    </div>
  );
}

function NameForm({ onSubmit, error }: { onSubmit: (name: string, avatar: string) => void; error: string | null }) {
  const [name, setName] = useState(lastName());
  const [avatar, setAvatar] = useState<string>(() => {
    const saved = lastAvatar();
    return saved && (AVATARS as readonly string[]).includes(saved) ? saved : AVATARS[Math.floor(Math.random() * AVATARS.length)];
  });
  const [missing, setMissing] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  // Arrow keys move through the icons (one Tab stop for the whole group, like native radios).
  const onGridKey = (e: React.KeyboardEvent) => {
    // rows are 8 wide, or 6 on narrow phones
    const cols = gridRef.current ? getComputedStyle(gridRef.current).gridTemplateColumns.split(" ").length : 8;
    const step = { ArrowRight: 1, ArrowDown: cols, ArrowLeft: -1, ArrowUp: -cols }[e.key];
    if (!step) return;
    e.preventDefault();
    const i = (AVATARS.indexOf(avatar as (typeof AVATARS)[number]) + step + AVATARS.length) % AVATARS.length;
    setAvatar(AVATARS[i]);
    gridRef.current?.querySelectorAll<HTMLButtonElement>("button")[i]?.focus();
  };
  return (
    <Center>
      <form
        className="card name-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) {
            setMissing(true);
            nameRef.current?.focus();
            return;
          }
          rememberName(name.trim());
          rememberAvatar(avatar);
          onSubmit(name.trim(), avatar);
        }}
      >
        <h2>Pick a nickname</h2>
        <p className="muted">Use your first name or a fun nickname — not your full name.</p>
        <input
          ref={nameRef}
          autoFocus
          value={name}
          maxLength={LIMITS.maxNameLength}
          onChange={(e) => {
            setName(e.target.value);
            if (e.target.value.trim()) setMissing(false);
          }}
          placeholder="Nickname"
          aria-label="Nickname"
          aria-invalid={missing || undefined}
          aria-describedby={missing ? "name-missing" : undefined}
        />
        {missing && <p id="name-missing" className="error" role="alert">Type a nickname first.</p>}
        <fieldset className="avatar-pick">
          <legend>Pick your icon</legend>
          <div className="avatar-grid" role="radiogroup" aria-label="Pick your icon" ref={gridRef} onKeyDown={onGridKey}>
            {AVATARS.map((a) => (
              <button
                key={a} type="button" role="radio" aria-checked={a === avatar} tabIndex={a === avatar ? 0 : -1}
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

const round4 = (n: number) => Math.round(n * 1e4) / 1e4;

/** What a screen reader hears when the round moves on (the live region only speaks on change). */
function announce(
  phase: string,
  country: string | undefined,
  you: { locked: boolean; guess: unknown; last: { km: number; score: number } | null; rank: number },
  pinned: boolean,
  players: number,
): string {
  if (phase === "question") {
    if (you.locked) return "Locked in. Waiting for the others.";
    if (pinned) return "Pin dropped. Press Lock in guess when you're sure.";
    return `Find ${country}.`;
  }
  if (phase === "heatmap") return you.guess ? "Round over. Your pin counted." : "Round over. You didn't drop a pin.";
  if (phase === "reveal") {
    const res = you.last ? `${km(you.last.km)}, plus ${fmt(you.last.score)} points.` : "No guess this round.";
    return `It's ${country}. ${res} You're ${ordinal(you.rank)} of ${players}.`;
  }
  return "";
}

/** End-of-game recap: the student's own rounds, best one marked, so there's a story to tell. */
function Recap({ rounds }: { rounds: { country: string; km: number | null; score: number }[] }) {
  const best = rounds.reduce((b, r, i) => (r.km !== null && r.score > (rounds[b]?.score ?? -1) ? i : b), -1);
  return (
    <section className="recap" aria-labelledby="recap-title">
      <h2 id="recap-title">Your rounds</h2>
      <ol>
        {rounds.map((r, i) => (
          <li key={i} className={i === best ? "best" : ""}>
            <span className="recap-country">
              {r.country}
              {i === best && <span className="best-tag">Best</span>}
            </span>
            <span className="recap-km">{r.km === null ? "No pin" : km(r.km)}</span>
            <strong className="recap-pts">+{fmt(r.score)}</strong>
          </li>
        ))}
      </ol>
    </section>
  );
}
