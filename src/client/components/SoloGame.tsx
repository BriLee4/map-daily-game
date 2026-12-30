import { useMemo, useState } from "react";
import { scoreGuess, type Position, type ScoredGuess } from "../../shared/geo";
import { HINT_COST, withHint } from "../../shared/practice";
import { DEFAULT_AVATAR } from "../../shared/protocol";
import { getCountry } from "../lib/countries";
import { hintFor } from "../lib/hints";
import { lastAvatar } from "../lib/identity";
import { recordGuess } from "../lib/misses";
import { useSound } from "../lib/sound";
import { CountUp, fmt, FollowUpButton, km } from "./bits";
import { useConfirm, type ConfirmRequest } from "./ConfirmDialog";
import { CountryFacts } from "./CountryFacts";
import { Globe, type GlobeResultLine } from "./Globe";
import { SoundButton } from "./SoundButton";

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
export function SoloGame({ title, ids, initial = [], hints = false, startRegion, onRound, onDone, onLeave, leaveNote }: {
  title: string;
  ids: string[];
  /** rounds already answered, to resume a saved game */
  initial?: SoloRound[];
  /** offer one hint per round, for a share of its points */
  hints?: boolean;
  /** region the globe shows when a round opens (default: the world view) */
  startRegion?: string;
  /** called with every answered round so far, right after each guess is checked */
  onRound?: (rounds: SoloRound[]) => void;
  /** called when the player leaves the last reveal */
  onDone: (rounds: SoloRound[]) => void;
  /** called when the player stops before the end */
  onLeave: () => void;
  /** what leaving means once rounds have been played: the text of the question asked first */
  leaveNote: Pick<ConfirmRequest, "title" | "body" | "action" | "cancel">;
}) {
  const sound = useSound("solo");
  const [ask, confirmDialog] = useConfirm();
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
    sound.play({ name: "lock" });
    sound.play({ name: "reveal", score: round.result.score, after: 0.2 });
  };
  const next = () => {
    if (i + 1 >= ids.length) {
      sound.play({ name: "finish" });
      return onDone(rounds);
    }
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
        <div className="bar-left">
          <button type="button" className="bar-btn" aria-label="Leave" title="Leave" onClick={() => (rounds.length ? ask({ ...leaveNote, onConfirm: onLeave }) : onLeave())}>←</button>
          <div className="round">{title} · {i + 1}/{ids.length}</div>
        </div>
        <div className="prompt"><span className="find">Find</span> <strong>{country.properties.name}</strong></div>
        <div className="bar-right">
          <div className="score-chip" title="Points so far"><CountUp value={totalScore(rounds)} from={totalScore(initial)} /></div>
          <SoundButton sound={sound} />
        </div>
      </header>
      {confirmDialog}
      <p className="sr-only" role="status">
        {answered
          ? `${country.properties.name}: ${km(answered.result.km)}. ${fmt(answered.result.score)} points.`
          : `Place ${i + 1} of ${ids.length}. Find ${country.properties.name}.`}
      </p>

      <Globe
        className="play-globe"
        onPick={answered ? undefined : (p) => { setPin(p); sound.play({ name: "pin" }); }}
        submit={{ key: "c", does: "checks it", run: check }}
        pin={answered ? null : pin}
        pinAvatar={avatar}
        answerId={answered ? answered.id : null}
        results={results}
        focus={answered ? [answered.guess] : null}
        resetKey={answered ? undefined : i}
        startRegion={startRegion}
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
              <span>+<CountUp value={answered.result.score} /> pts{answered.hinted && " with a hint"}</span>
            </div>
            <CountryFacts id={answered.id} />
            <FollowUpButton className="btn btn-primary btn-lg" onClick={next}>
              {i + 1 >= ids.length ? "See my results" : "Next"}
            </FollowUpButton>
          </div>
        )}
      </footer>
    </div>
  );
}
