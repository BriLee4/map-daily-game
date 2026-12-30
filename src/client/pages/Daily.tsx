import { useEffect, useRef, useState } from "react";
import { CountUp, fmt, km } from "../components/bits";
import { SoloGame, type SoloRound } from "../components/SoloGame";
import { allCountries, getCountry, loadCountries } from "../lib/countries";
import { loadGame, loadHistory, onDailyChange, recordResult, saveGame, useNow, type DailyGame } from "../lib/daily";
import { navigate } from "../lib/router";
import {
  bestStreak, countdown, currentStreak, DAILY_MAX, DAILY_ROUNDS, dailyPlaces, dailyTotal, puzzleNumber, puzzleStart, scoreBand, shareText,
  type DailyRecord,
} from "../../shared/daily";
import { getFacts } from "../../shared/facts";

/**
 * The daily challenge: the same five places for everyone on the same calendar day, one try.
 * No server: the puzzle comes from the date and progress stays in localStorage.
 */

interface State {
  game: DailyGame;
  history: DailyRecord[];
}

const today = () => puzzleNumber(new Date());

function pickFor(n: number): string[] {
  return dailyPlaces(n, allCountries().filter((c) => c.properties.pool).map(({ properties: { id, continent } }) => (
    { id, continent, difficulty: getFacts(id)?.difficulty ?? 3 }
  )));
}

/** Puzzle `n` as saved on this device, or a fresh start. Countries must be loaded. */
function open(n: number): State {
  const saved = loadGame();
  const game = saved?.n === n && saved.ids.every(getCountry) ? saved : { n, ids: pickFor(n), rounds: [] };
  // the page may have closed between saving the last round and recording the result
  return { game, history: game.rounds.length === DAILY_ROUNDS ? recordResult(game) : loadHistory() };
}

export function Daily() {
  const [state, setState] = useState<State | null>(null);
  const [failed, setFailed] = useState(false);
  /** false while the last reveal is still on screen */
  const [leftGame, setLeftGame] = useState(true);
  const [justFinished, setJustFinished] = useState(false);
  const [introDone, setIntroDone] = useState(false);
  /** bumped to restart SoloGame from what another tab saved */
  const [reload, setReload] = useState(0);
  const latest = useRef(state);
  latest.current = state;

  const show = (n: number) => {
    setState(open(n));
    setLeftGame(true);
    setJustFinished(false);
  };

  useEffect(() => {
    let gone = false;
    loadCountries().then(() => !gone && show(today()), () => !gone && setFailed(true));
    return () => { gone = true; };
  }, []);

  // One try per day also means one across tabs: follow whichever tab is ahead.
  const follow = () => {
    const now = latest.current;
    if (!now) return;
    const saved = open(now.game.n);
    const ahead = saved.game.rounds.length > now.game.rounds.length;
    const finished = saved.history.some((r) => r.n === now.game.n) && !now.history.some((r) => r.n === now.game.n);
    if (!ahead && !finished) return;
    setState(saved);
    setLeftGame(true);
    setReload((r) => r + 1);
  };
  useEffect(() => onDailyChange(follow), []);

  if (failed) {
    return (
      <div className="center-page">
        <p>The map didn't load. Check your connection and try again.</p>
        <button className="btn btn-primary" onClick={() => location.reload()}>Try again</button>
      </div>
    );
  }
  if (!state) return <div className="center-page">Loading the globe…</div>;

  const { game, history } = state;
  const record = history.find((r) => r.n === game.n);
  if (record && leftGame) {
    return <Result key={game.n} record={record} game={game} history={history} focus={justFinished} onNext={() => show(today())} />;
  }
  if (!introDone && history.length === 0 && game.rounds.length === 0) {
    return <Intro n={game.n} onStart={() => { show(today()); setIntroDone(true); }} />;
  }

  // A game that is still open at midnight keeps its own puzzle; the next one is offered on the result.
  const onRound = (rounds: SoloRound[]) => {
    const next = { ...game, rounds };
    if (!saveGame(next)) return follow();
    setLeftGame(false);
    setState({ game: next, history: rounds.length === DAILY_ROUNDS ? recordResult(next) : history });
  };
  return (
    <SoloGame
      key={`${game.n}:${reload}`}
      title={`Daily #${game.n}`}
      ids={game.ids}
      initial={game.rounds}
      onRound={onRound}
      onDone={() => { setLeftGame(true); setJustFinished(true); }}
      onLeave={() => navigate("/")}
      leaveNote={{
        title: "Leave for now?",
        body: record ? "Your result is saved on this device."
          : game.n === today() ? `Your progress is saved on this device. You can finish #${game.n} until midnight.`
          : `It's past midnight, so #${game.n} can only be finished now. The next puzzle is ready.`,
        action: "Leave",
        cancel: "Keep playing",
      }}
    />
  );
}

/** Only for a first visit, often from a friend's shared link. */
function Intro({ n, onStart }: { n: number; onStart: () => void }) {
  return (
    <main className="center-page">
      <div className="card daily-intro">
        <h1>Daily Challenge</h1>
        <p><strong>#{n}</strong> · {puzzleDate(n)}</p>
        <ul>
          <li>Find 5 places on the globe, from easy to hard. They are countries, and now and then a US state.</li>
          <li>The closer your pin, the more points: up to 5,000 each.</li>
          <li>Everyone gets the same 5, and you get one try.</li>
        </ul>
        <button className="btn btn-primary btn-lg" onClick={onStart} autoFocus>Start</button>
        <HomeLink />
      </div>
    </main>
  );
}

function Result({ record, game, history, focus, onNext }: {
  record: DailyRecord;
  game: DailyGame;
  history: DailyRecord[];
  focus: boolean;
  onNext: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  // Coming from the last reveal, the button that had focus is gone: move on to the score so it is read out.
  useEffect(() => { if (focus) heading.current?.focus(); }, [focus]);
  const now = useNow(1000);
  const current = puzzleNumber(now);
  const streak = currentStreak(history, current);
  const best = bestStreak(history);
  const average = Math.round(history.reduce((s, r) => s + dailyTotal(r), 0) / history.length);
  const total = dailyTotal(record);
  return (
    <main className={`page daily-result ${focus ? "enter" : ""}`}>
      <header>
        <p className="daily-date">Daily Challenge <strong>#{record.n}</strong> · {puzzleDate(record.n)}</p>
        <h1 ref={heading} tabIndex={-1}><span aria-hidden="true"><CountUp value={total} from={focus ? 0 : total} /></span><span className="sr-only">{fmt(total)} points</span></h1>
        <p>out of {fmt(DAILY_MAX)}</p>
      </header>

      <Share text={shareText(record, currentStreak(history, record.n), `${location.origin}/daily`)} />

      <ol className="daily-rounds" aria-label="Your guesses">
        {record.scores.map((score, i) => {
          const round = game.rounds[i] as SoloRound | undefined;
          return (
            <li key={game.ids[i]}>
              <span className={`daily-square ${scoreBand(score)}`} aria-hidden="true" />
              <span className="name">{getCountry(game.ids[i])?.properties.name}</span>
              <span className="muted">{round && km(round.result.km)}</span>
              <strong>{fmt(score)}</strong>
            </li>
          );
        })}
      </ol>

      <section className="daily-next" aria-label="Next puzzle">
        {current > record.n
          ? <><p>A new puzzle is ready.</p><button className="btn btn-primary btn-lg" onClick={onNext}>Play #{current}</button></>
          : <p>Next puzzle in <strong role="timer">{countdown(puzzleStart(record.n + 1).getTime() - now.getTime())}</strong></p>}
      </section>

      <section className="card daily-stats" aria-label="Your daily stats">
        <dl>
          <Stat label="Streak" value={streak} />
          <Stat label="Best streak" value={best} />
          <Stat label="Played" value={history.length} />
          <Stat label="Average" value={average} />
        </dl>
        {history.length > 1 && <Recent history={history} until={record.n} />}
      </section>

      <div className="daily-links">
        <a href="/practice" onClick={(e) => { e.preventDefault(); navigate("/practice"); }}>Practice more</a>
        <HomeLink />
      </div>
    </main>
  );
}

const Stat = ({ label, value }: { label: string; value: number }) => <div><dt>{label}</dt><dd>{fmt(value)}</dd></div>;

/** Scores of the last seven puzzles, with a gap where a day was missed. */
function Recent({ history, until }: { history: DailyRecord[]; until: number }) {
  const from = Math.max(1, until - 6);
  const days = Array.from({ length: until - from + 1 }, (_, i) => history.find((r) => r.n === from + i) ?? { n: from + i, scores: null });
  return (
    <figure className="daily-recent">
      <figcaption>Last {days.length} puzzles</figcaption>
      <ol>
        {days.map((d) => {
          const total = d.scores && dailyTotal({ n: d.n, scores: d.scores });
          const label = total === null ? "not played" : `${fmt(total)} points`;
          return (
            <li key={d.n} title={`#${d.n}: ${label}`} className={d.n === until ? "now" : ""}>
              <span className="sr-only">Puzzle {d.n}: {label}</span>
              <span className="value" aria-hidden="true">{total === null ? "missed" : `${(total / 1000).toFixed(1)}k`}</span>
              {total !== null && <span className="bar" aria-hidden="true" style={{ height: `${(total / DAILY_MAX) * 64}px` }} />}
              <span className="n" aria-hidden="true">#{d.n}</span>
            </li>
          );
        })}
      </ol>
    </figure>
  );
}

function Share({ text }: { text: string }) {
  const [status, setStatus] = useState<"" | "copied" | "manual">("");
  useEffect(() => {
    if (status !== "copied") return;
    const t = setTimeout(() => setStatus(""), 3000);
    return () => clearTimeout(t);
  }, [status]);

  const share = async () => {
    setStatus("");
    if (matchMedia("(pointer: coarse)").matches && navigator.share) {
      try {
        return await navigator.share({ text });
      } catch (e) {
        if ((e as Error)?.name === "AbortError") return; // closed the share sheet: nothing went wrong
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      setStatus("copied");
    } catch {
      setStatus("manual");
    }
  };

  return (
    <div className="daily-share">
      <button className="btn btn-primary btn-lg" onClick={share}>{status === "copied" ? "Copied!" : "Share my result"}</button>
      <span className="sr-only" role="status">{status === "copied" ? "Copied. Paste it anywhere." : status === "manual" ? "Couldn't copy. The text is below." : ""}</span>
      {status === "manual" && (
        <label>
          Couldn't copy it for you. Copy this text:
          <textarea readOnly rows={text.split("\n").length} value={text} ref={(el) => el?.select()} onFocus={(e) => e.target.select()} />
        </label>
      )}
    </div>
  );
}

const HomeLink = () => <a href="/" onClick={(e) => { e.preventDefault(); navigate("/"); }}>← Home</a>;

const puzzleDate = (n: number) => puzzleStart(n).toLocaleDateString("en", { weekday: "long", day: "numeric", month: "long" });
