import { useMemo, useState } from "react";
import { scoreGuess, type Position, type ScoredGuess } from "../../shared/geo";
import { DEFAULT_AVATAR } from "../../shared/protocol";
import { getCountry } from "../lib/countries";
import { lastAvatar } from "../lib/identity";
import { fmt, km } from "./bits";
import { CountryFacts } from "./CountryFacts";
import { Globe, type GlobeResultLine } from "./Globe";

/** One answered round of a solo game. */
export interface SoloRound {
  id: string;
  guess: Position;
  result: ScoredGuess;
}
export const totalScore = (rounds: SoloRound[]) => rounds.reduce((s, r) => s + r.result.score, 0);

/**
 * Plays a list of countries one by one in the browser (practice and the daily challenge).
 * Countries must already be loaded (loadCountries).
 */
export function SoloGame({ title, ids, initial = [], onRound, onDone }: {
  title: string;
  ids: string[];
  /** rounds already answered, to resume a saved game */
  initial?: SoloRound[];
  /** called with every answered round so far, right after each guess is checked */
  onRound?: (rounds: SoloRound[]) => void;
  /** called when the player leaves the last reveal */
  onDone: (rounds: SoloRound[]) => void;
}) {
  const [rounds, setRounds] = useState(initial);
  const [i, setI] = useState(Math.min(initial.length, ids.length - 1));
  const [pin, setPin] = useState<Position | null>(null);
  const avatar = useMemo(() => lastAvatar() ?? DEFAULT_AVATAR, []);
  const country = getCountry(ids[i])!;
  const answered: SoloRound | undefined = rounds[i];

  const check = () => {
    if (!pin || answered) return;
    const next = [...rounds, { id: ids[i], guess: pin, result: scoreGuess(pin, country.geometry) }];
    setRounds(next);
    onRound?.(next);
  };
  const next = () => {
    if (i + 1 >= ids.length) return onDone(rounds);
    setPin(null);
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
      />

      <footer className="play-foot">
        {!answered && (pin
          ? <button className="btn btn-primary btn-lg" onClick={check}>Check my guess</button>
          : <p className="hint">Tap the globe to drop your pin</p>)}
        {answered && (
          <div className="practice-result">
            <div className="result-card">
              <strong>{km(answered.result.km)}</strong>
              <span>+{fmt(answered.result.score)} pts</span>
            </div>
            <CountryFacts id={answered.id} />
            <button className="btn btn-primary btn-lg" onClick={next} autoFocus>
              {i + 1 >= ids.length ? "See my results" : "Next country"}
            </button>
          </div>
        )}
      </footer>
    </div>
  );
}
