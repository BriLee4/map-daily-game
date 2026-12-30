import { useEffect, useMemo, useState } from "react";
import { fmt, km } from "../components/bits";
import { SoloGame, totalScore, type SoloRound } from "../components/SoloGame";
import { allCountries, getCountry, loadCountries } from "../lib/countries";
import { navigate } from "../lib/router";
import { safeGet, safeSet } from "../lib/storage";

/**
 * Solo practice: no sign-in, no server. Countries come from the same random pool the live game
 * uses, scoring is the same function, and nothing leaves the browser (only a best score per
 * region is kept in localStorage).
 */

const WORLD = "World";
const ROUND_CHOICES = [5, 10, 20];

export function Practice() {
  const [loaded, setLoaded] = useState(false);
  useEffect(() => void loadCountries().then(() => setLoaded(true)), []);
  const [game, setGame] = useState<{ region: string; ids: string[] } | null>(null);
  const [done, setDone] = useState<SoloRound[] | null>(null);

  if (!loaded) return <div className="center-page">Loading the globe…</div>;
  if (!game) return <Setup onStart={(region, n) => { setGame({ region, ids: pick(region, n) }); setDone(null); }} />;
  if (done) return <Summary region={game.region} rounds={done} total={totalScore(done)} onRestart={() => setGame(null)} />;
  return <SoloGame key={game.ids.join()} title="Practice" ids={game.ids} onDone={setDone} />;
}

function regions(): { name: string; count: number }[] {
  const by = new Map<string, number>();
  for (const c of allCountries()) if (c.properties.pool) by.set(c.properties.continent, (by.get(c.properties.continent) ?? 0) + 1);
  const list = [...by].map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name));
  return [{ name: WORLD, count: list.reduce((s, r) => s + r.count, 0) }, ...list];
}

function pick(region: string, n: number): string[] {
  const ids = allCountries()
    .filter((c) => c.properties.pool && (region === WORLD || c.properties.continent === region))
    .map((c) => c.properties.id);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids.slice(0, n);
}

function Setup({ onStart }: { onStart: (region: string, rounds: number) => void }) {
  const list = useMemo(regions, []);
  const [region, setRegion] = useState(() => {
    const saved = safeGet("gg-practice-region");
    return list.some((r) => r.name === saved) ? saved! : WORLD;
  });
  const [rounds, setRounds] = useState(10);
  const best = getBest(region, rounds);
  return (
    <div className="center-page">
      <div className="card practice-setup">
        <h1>Practice on your own</h1>

        <fieldset className="practice-field">
          <legend>Where?</legend>
          <div className="choice-grid">
            {list.map((r) => (
              <button key={r.name} type="button" className={r.name === region ? "on" : ""} aria-pressed={r.name === region} onClick={() => setRegion(r.name)}>
                {r.name}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="practice-field">
          <legend>How many countries?</legend>
          <div className="choice-grid three">
            {ROUND_CHOICES.map((n) => (
              <button key={n} type="button" className={n === rounds ? "on" : ""} aria-pressed={n === rounds} onClick={() => setRounds(n)}>
                {n}
              </button>
            ))}
          </div>
        </fieldset>

        {best !== null && <p className="muted">Your best here: <strong>{fmt(best)}</strong> pts</p>}
        <button className="btn btn-primary btn-lg" onClick={() => { safeSet("gg-practice-region", region); onStart(region, rounds); }}>
          Start practice
        </button>
        <a className="teacher-link" href="/" onClick={(e) => { e.preventDefault(); navigate("/"); }}>← Back</a>
      </div>
    </div>
  );
}

function Summary({ region, rounds, total, onRestart }: { region: string; rounds: SoloRound[]; total: number; onRestart: () => void }) {
  const [prevBest] = useState(() => getBest(region, rounds.length));
  useEffect(() => {
    if (prevBest === null || total > prevBest) setBest(region, rounds.length, total);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const max = rounds.length * 5000;
  return (
    <div className="page final-student practice-summary">
      <p className="eyebrow">Practice · {region}</p>
      <h1>{fmt(total)} pts</h1>
      <p className="muted">
        out of {fmt(max)}
        {prevBest === null ? "" : total > prevBest ? " · new personal best!" : ` · your best is ${fmt(prevBest)}`}
      </p>
      <ol className="practice-rounds">
        {rounds.map((r) => (
          <li key={r.id}>
            <span>{getCountry(r.id)?.properties.name}</span>
            <span className="muted">{km(r.result.km)}</span>
            <strong>{fmt(r.result.score)}</strong>
          </li>
        ))}
      </ol>
      <button className="btn btn-primary btn-lg" onClick={onRestart}>Practice again</button>
      <button className="btn" onClick={() => navigate("/")}>Home</button>
    </div>
  );
}

// ---- per-device best scores (a convenience; may be unavailable in private windows)
const bestKey = (region: string, n: number) => `gg-practice-best:${region}:${n}`;
function getBest(region: string, n: number): number | null {
  const v = safeGet(bestKey(region, n));
  return v === null || Number.isNaN(+v) ? null : +v;
}
function setBest(region: string, n: number, score: number) {
  safeSet(bestKey(region, n), String(score));
}
