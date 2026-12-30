import { useEffect, useMemo, useState } from "react";
import { getFacts, type Difficulty } from "../../shared/facts";
import { collapseStates, US_REGION } from "../../shared/pool";
import { MISS_KM, roundOptions, shuffled } from "../../shared/practice";
import { viewAround, type View } from "../../shared/view";
import { fmt, km } from "../components/bits";
import { SoloGame, totalScore, type SoloRound } from "../components/SoloGame";
import { allCountries, getCountry, loadCountries, type CountryFeature } from "../lib/countries";
import { getMisses } from "../lib/misses";
import { navigate } from "../lib/router";
import { safeGet, safeSet } from "../lib/storage";

/**
 * Solo practice: no sign-in, no server. Countries come from the same random pool the live game
 * uses, scoring is the same function, and nothing leaves the browser (best scores and the list of
 * places to review are kept in localStorage).
 */

const WORLD = "World";
const ROUND_CHOICES = [5, 10, 20];
const LEVELS: { level: Difficulty | null; name: string }[] = [
  { level: null, name: "Any" },
  { level: 1, name: "Easy" },
  { level: 2, name: "Medium" },
  { level: 3, name: "Hard" },
];
const levelName = (level: Difficulty | null) => LEVELS.find((l) => l.level === level)!.name;
/** Fewer matching places than this is not much of a game, so the level is switched off. */
const MIN_COUNTRIES = 3;

interface Game {
  title: string;
  /** shown above the results */
  label: string;
  ids: string[];
  /** rounds asked for; there may be fewer places */
  rounds: number;
  startView?: View;
  /** localStorage key of the best score, null for a review game (every one is different) */
  bestKey: string | null;
}

export function Practice() {
  const [loaded, setLoaded] = useState(false);
  useEffect(() => void loadCountries().then(() => setLoaded(true)), []);
  const [game, setGame] = useState<Game | null>(null);
  const [done, setDone] = useState<SoloRound[] | null>(null);

  const start = (g: Game | null) => { setGame(g); setDone(null); };
  const startMisses = (rounds: number) =>
    start({ title: "My misses", label: "My misses", ids: shuffled(knownMisses()).slice(0, rounds), rounds, bestKey: null });

  if (!loaded) return <div className="center-page">Loading the globe…</div>;
  if (!game) return <Setup onStart={start} onMisses={startMisses} />;
  if (done) return <Summary game={game} rounds={done} onRestart={() => start(null)} onMisses={() => startMisses(game.rounds)} />;
  return <SoloGame key={game.ids.join()} title={game.title} ids={game.ids} hints startView={game.startView} onDone={setDone} />;
}

/** The review list, without any id the map no longer has. */
const knownMisses = () => getMisses().filter((id) => getCountry(id));

function inRegion(region: string): CountryFeature[] {
  return allCountries().filter((c) => c.properties.pool && (region === WORLD || c.properties.continent === region));
}
function matching(region: string, level: Difficulty | null): string[] {
  const all = inRegion(region).map((c) => c.properties.id);
  const ids = level === null ? all : all.filter((id) => getFacts(id)?.difficulty === level);
  return region === WORLD ? collapseStates(ids, Math.random) : ids;
}

/**
 * Frames the whole region, not just the countries picked, so the opening view gives nothing away.
 * Built from label points (mid-country), as Russia and France reach far outside their region; the extra
 * margin keeps the outer coasts in view. The United States opens on the lower 48: Alaska and Hawaii are a
 * drag away.
 */
function regionView(region: string): View | undefined {
  if (region === WORLD) return undefined;
  const places = inRegion(region).map((c) => c.properties).filter((p) => p.id !== "US-AK" && p.id !== "US-HI");
  const view = viewAround(places.map((p) => [p.lx, p.ly]));
  if (!view) return undefined;
  if (region === US_REGION) return { ...view, radiusKm: view.radiusKm + 200, halfHeightKm: 1800 };
  return { ...view, radiusKm: view.radiusKm + 600 };
}

function Setup({ onStart, onMisses }: { onStart: (game: Game) => void; onMisses: (rounds: number) => void }) {
  const regions = useMemo(() => [WORLD, ...new Set(inRegion(WORLD).map((c) => c.properties.continent).sort())], []);
  const [region, setRegion] = useState(() => {
    const saved = safeGet("gg-practice-region");
    return regions.find((r) => r === saved) ?? WORLD;
  });
  const [wantedLevel, setLevel] = useState<Difficulty | null>(() => {
    const saved = safeGet("gg-practice-level");
    return LEVELS.find((l) => String(l.level) === saved)?.level ?? null;
  });
  const [wantedRounds, setRounds] = useState(10);
  const misses = useMemo(() => knownMisses().length, []);

  // Keep what the player asked for, but play the closest thing this region can offer.
  const enough = (level: Difficulty | null) => matching(region, level).length >= MIN_COUNTRIES;
  const level = enough(wantedLevel) ? wantedLevel : null;
  const ids = matching(region, level);
  const options = roundOptions(ids.length, ROUND_CHOICES);
  const rounds = options.filter((n) => n <= wantedRounds).pop() ?? options[0];
  const bestKey = bestKeyFor(region, rounds, level);
  const best = getBest(bestKey);

  const start = () => {
    safeSet("gg-practice-region", region);
    safeSet("gg-practice-level", String(level));
    onStart({
      title: "Practice",
      label: ["Practice", region, ...(level === null ? [] : [levelName(level)])].join(" · "),
      ids: shuffled(ids).slice(0, rounds),
      rounds: wantedRounds,
      startView: regionView(region),
      bestKey,
    });
  };

  return (
    <div className="center-page">
      <div className="card practice-setup">
        <h1>Practice on your own</h1>

        <fieldset className="practice-field">
          <legend>Where?</legend>
          <div className="choice-grid regions">
            {regions.map((r) => (
              <Choice key={r} on={r === region} onClick={() => setRegion(r)}>{r}</Choice>
            ))}
          </div>
        </fieldset>

        <fieldset className="practice-field">
          <legend>How hard?</legend>
          <div className="choice-grid four">
            {LEVELS.map((l) => (
              <Choice key={l.name} on={l.level === level} disabled={!enough(l.level)} onClick={() => setLevel(l.level)}>{l.name}</Choice>
            ))}
          </div>
        </fieldset>

        <fieldset className="practice-field">
          <legend>How many places?</legend>
          <div className="choice-grid three">
            {options.map((n) => (
              <Choice key={n} on={n === rounds} onClick={() => setRounds(n)}>{ROUND_CHOICES.includes(n) ? n : `All ${n}`}</Choice>
            ))}
          </div>
        </fieldset>

        {best !== null && <p className="muted">Your best here: <strong>{fmt(best)}</strong> pts</p>}
        <button className="btn btn-primary btn-lg" onClick={start}>Start practice</button>
        {misses > 0
          ? <MissesButton count={misses} rounds={wantedRounds} onClick={() => onMisses(wantedRounds)} />
          : <p className="muted practice-note">Places you miss by more than {fmt(MISS_KM)} km are saved here to review.</p>}
        <a className="teacher-link" href="/" onClick={(e) => { e.preventDefault(); navigate("/"); }}>← Back</a>
      </div>
    </div>
  );
}

function Choice({ on, disabled, onClick, children }: { on: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" className={on ? "on" : ""} aria-pressed={on} disabled={disabled} onClick={onClick}>{children}</button>;
}

function MissesButton({ count, rounds, onClick }: { count: number; rounds: number; onClick: () => void }) {
  return (
    <button className="btn btn-lg misses-btn" onClick={onClick}>
      Practice my misses ({count > rounds ? `${rounds} of ${count}` : count})
    </button>
  );
}

function Summary({ game, rounds, onRestart, onMisses }: { game: Game; rounds: SoloRound[]; onRestart: () => void; onMisses: () => void }) {
  const { bestKey } = game;
  const total = totalScore(rounds);
  const [prevBest] = useState(() => getBest(bestKey));
  useEffect(() => {
    if (bestKey && (prevBest === null || total > prevBest)) safeSet(bestKey, String(total));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [misses] = useState(() => knownMisses());
  const toReview = rounds.filter((r) => misses.includes(r.id));
  return (
    <div className="page final-student practice-summary">
      <p className="eyebrow">{game.label}</p>
      <h1>{fmt(total)} pts</h1>
      <p className="muted">
        out of {fmt(rounds.length * 5000)}
        {prevBest === null ? "" : total > prevBest ? " · new personal best!" : ` · your best is ${fmt(prevBest)}`}
      </p>
      <ol className="practice-rounds">
        {rounds.map((r) => (
          <li key={r.id}>
            <span>
              {getCountry(r.id)?.properties.name}
{" "}
              <span className="round-tags">
                {toReview.includes(r) && <span className="round-tag review">Review</span>}
                {r.hinted && <span className="round-tag">Hint</span>}
              </span>
            </span>
            <span className="muted">{km(r.result.km)}</span>
            <strong>{fmt(r.result.score)}</strong>
          </li>
        ))}
      </ol>
      <p className="muted practice-note">{reviewNote(toReview.length, misses.length)}</p>
      {misses.length > 0 && <MissesButton count={misses.length} rounds={game.rounds} onClick={onMisses} />}
      <button className="btn btn-primary btn-lg" onClick={onRestart}>Practice again</button>
      <button className="btn" onClick={() => navigate("/")}>Home</button>
    </div>
  );
}

function reviewNote(here: number, total: number): string {
  if (total === 0) return "Nothing left to review. Well done!";
  if (here === 0) return `Nothing to review from this game. ${total} left from earlier.`;
  return "Places marked Review are saved on this device. Find one without a hint to clear it.";
}

// ---- per-device best scores (a convenience; may be unavailable in private windows)
function bestKeyFor(region: string, n: number, level: Difficulty | null) {
  return `gg-practice-best:${region}:${n}${level === null ? "" : `:${levelName(level)}`}`;
}
function getBest(key: string | null): number | null {
  const v = key && safeGet(key);
  return !v || Number.isNaN(+v) ? null : +v;
}
