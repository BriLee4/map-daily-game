import { useMemo, useState } from "react";
import { scoreGuess, type Position, type ScoredGuess } from "../../shared/geo";
import { HINT_COST, withHint } from "../../shared/practice";
import { DEFAULT_AVATAR } from "../../shared/protocol";
import type { View } from "../../shared/view";
import { getCountry } from "../lib/countries";
import { hintFor } from "../lib/hints";
import { lastAvatar } from "../lib/identity";
import { recordGuess } from "../lib/misses";
import { fmt, km } from "./bits";
import { CountryFacts } from "./CountryFacts";
import { Globe, type GlobeResultLine } from "./Globe";

/** One answered round of a solo game. */
export interface SoloRound {
  id: string;
  guess: Position;
  /** the score already has the cost of a hint taken off */
  result: ScoredGuess;
  hinted?: boolean;
}
export const totalScore = (rounds: SoloRound[]) => rounds.reduce((s, r) => s + r.result.score, 0);

/**
 * Plays a list of countries or US states one by one in the browser (practice and the daily challenge).
 * Their shapes must already be loaded (loadCountries). Each new answer also updates the review list
 * behind "practice my misses"; rounds passed in as `initial` were recorded when they were played.
 */
export function SoloGame({ title, ids, initial = [], hints = false, startView, onRound, onDone }: {
  title: string;
  ids: string[];
  /** rounds already answered, to resume a saved game */
  initial?: SoloRound[];
  /** offer one hint per round, for a share of its points */
  hints?: boolean;
  /** what the globe shows when a round opens (default: the world view) */
  startView?: View;
  /** called with every answered round so far, right after each guess is checked */
  onRound?: (rounds: SoloRound[]) => void;
  /** called when the player leaves the last reveal */
  onDone: (rounds: SoloRound[]) => void;
}) {
  const [rounds, setRounds] = useState(initial);
  const [i, setI] = useState(Math.min(initial.length, ids.length - 1));
  const [pin, setPin] = useState<Position | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const avatar = useMemo(() => lastAvatar() ?? DEFAULT_AVATAR, []);
  const country = getCountry(ids[i])!;
  const answered: SoloRound | undefined = rounds[i];

  const check = () => {
    if (!pin || answered) return;
    const result = scoreGuess(pin, country.geometry);
    const round: SoloRound = { id: ids[i], guess: pin, result };
    if (hint) {
      round.hinted = true;
      round.result = { ...result, score: withHint(result.score) };
    }
    const next = [...rounds, round];
    setRounds(next);
    recordGuess(round.id, result.km, !!hint);
    onRound?.(next);
  };
  const next = () => {
    if (i + 1 >= ids.length) return onDone(rounds);
    setPin(null);
    setHint(null);
    setI(i + 1);
  };

  const results: GlobeResultLine[] = useMemo(
    () => (answered ? [{ guess: answered.guess, nearest: answered.result.nearest, score: answered.result.score, mine: true, avatar }] : []),
    [answered, avatar],
  );

  return (
    <div className="play">
      <header className="play-bar">
        <div className="round">{title} · {i + 1}/{ids.length}</div>
        <div className="prompt"><span className="find">Find</span> <strong>{country.properties.name}</strong></div>
        <div className="score-chip">{fmt(totalScore(rounds))}</div>
      </header>

      <Globe
        className="play-globe"
        onPick={answered ? undefined : setPin}
        pin={answered ? null : pin}
        pinAvatar={avatar}
        answerId={answered ? answered.id : null}
        results={results}
        focus={answered ? [answered.guess] : null}
        resetKey={answered ? undefined : i}
        startView={startView}
      />

      <footer className="play-foot">
        {!answered && hint && <p className="hint-text" role="status">{hint}</p>}
        {!answered && (
          <div className="solo-actions">
            {hints && !hint && (
              <button className="btn" onClick={() => setHint(hintFor(ids[i]))}>
                Hint <span className="hint-cost">-{HINT_COST * 100}% pts</span>
              </button>
            )}
            {pin
              ? <button className="btn btn-primary btn-lg" onClick={check}>Check my guess</button>
              : <p className="hint">Tap the globe to drop your pin</p>}
          </div>
        )}
        {answered && (
          <div className="practice-result">
            <div className="result-card">
              <strong>{km(answered.result.km)}</strong>
              <span>+{fmt(answered.result.score)} pts{answered.hinted && " with a hint"}</span>
            </div>
            <CountryFacts id={answered.id} />
            <button className="btn btn-primary btn-lg" onClick={next} autoFocus>
              {i + 1 >= ids.length ? "See my results" : "Next"}
            </button>
          </div>
        )}
      </footer>
    </div>
  );
}
