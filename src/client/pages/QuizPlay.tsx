import { useEffect, useRef, useState } from "react";
import type { YouState } from "../../shared/protocol";
import { ConnBadge, fmt, ordinal, Timer } from "../components/bits";
import { Globe } from "../components/Globe";
import { enterFullscreen, useLockdown } from "../lib/lockdown";
import { useCountdown, type PartyConn } from "../lib/useParty";

/**
 * Quiz format, student side: every student works through the countries on their own clock.
 * Countries light up under the cursor; click one, then submit. Only the right country scores,
 * and answering faster scores more.
 */
export function QuizPlay({ conn, you, lockdown }: { conn: PartyConn; you: YouState; lockdown: boolean }) {
  const { send } = conn;
  const quiz = you.quiz;
  const { needsFullscreen } = useLockdown(lockdown && !!quiz && !quiz.done, send, conn.status === "open");
  const question = quiz?.question ?? null;
  const feedback = quiz?.feedback ?? null;
  const seconds = useCountdown(question?.endsAt ?? null, conn.clockOffset);
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => setSelected(null), [quiz?.index, question?.endsAt]);

  const canPick = !!question && seconds > 0;
  const submit = () => {
    if (!canPick || !selected) return;
    send({ t: "quizAnswer", countryId: selected });
  };

  // Time ran out: tell the server so it moves this student on (it also checks the clock itself).
  const timedOut = useRef<number | null>(null);
  useEffect(() => {
    if (!question || seconds > 0 || timedOut.current === question.endsAt) return;
    timedOut.current = question.endsAt;
    send({ t: "quizAnswer", countryId: null });
  }, [question, seconds, send]);

  // Enter submits, so keyboard users don't lose time reaching for the button.
  const submitRef = useRef(submit);
  submitRef.current = submit;
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) submitRef.current();
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  if (!quiz) return <div className="center-page">Loading the quiz…</div>;

  if (quiz.done)
    return (
      <div className="page final-student quiz-done">
        <ConnBadge status={conn.status} />
        <p className="eyebrow">Quiz complete</p>
        <h1>{fmt(you.score)} pts</h1>
        <p className="big-score">{quiz.correct} / {quiz.total} correct</p>
        <p className="muted">You're {ordinal(you.rank)} so far. Waiting for your teacher to end the quiz…</p>
        <QuizHistory history={quiz.history} />
      </div>
    );

  return (
    <div className="play">
      <ConnBadge status={conn.status} />
      {needsFullscreen && (
        <div className="lockdown-gate" role="dialog" aria-modal="true" aria-labelledby="lockdown-title">
          <div className="card">
            <h2 id="lockdown-title">{you.awayCount > 0 ? "You left the quiz" : "This quiz runs full screen"}</h2>
            <p>
              {you.awayCount > 0
                ? "Your teacher can see each time you leave. Your timer is still running."
                : "Leaving full screen or switching tabs is shown to your teacher."}
            </p>
            <button className="btn btn-primary btn-lg" onClick={enterFullscreen} autoFocus>
              {you.awayCount > 0 ? "Back to the quiz" : "Go full screen"}
            </button>
          </div>
        </div>
      )}
      <header className="play-bar">
        <div className="round">Question {quiz.index + 1}/{quiz.total}</div>
        <div className="prompt">
          <span className="find">Find</span> <strong>{question?.name ?? feedback?.name}</strong>
        </div>
        {question ? <Timer seconds={seconds} total={quiz.timerSeconds} /> : <div className="score-chip">{fmt(you.score)}</div>}
      </header>

      <Globe
        className="play-globe"
        onPickCountry={canPick ? setSelected : undefined}
        selectedId={canPick ? selected : null}
        correctId={feedback?.answerId}
        wrongId={feedback && !feedback.correct ? feedback.pickedId : null}
        frameId={feedback && !feedback.correct ? feedback.answerId : null}
      />

      <footer className="play-foot">
        {question && (
          selected ? (
            <button className="btn btn-primary btn-lg" onClick={submit} disabled={!canPick}>Submit answer</button>
          ) : (
            <p className="hint">Click the country, then submit</p>
          )
        )}
        {!question && !feedback && <p className="hint">Saving…</p>}
        {feedback && (
          <div className="practice-result">
            <div className={`result-card quiz-feedback ${feedback.correct ? "right" : "wrong"}`} role="status">
              {feedback.correct ? (
                <>
                  <strong>Correct!</strong>
                  <span>+{fmt(feedback.score)} pts</span>
                  <span className="muted">{secs(feedback.ms)}</span>
                </>
              ) : (
                <>
                  <strong>{feedback.pickedId ? "Not quite" : "Time's up"}</strong>
                  <span className="muted">{feedback.name} is shown in green</span>
                </>
              )}
            </div>
            <button className="btn btn-primary btn-lg" onClick={() => send({ t: "quizNext" })} autoFocus>
              {quiz.index + 1 >= quiz.total ? "Finish" : "Next country"}
            </button>
          </div>
        )}
      </footer>
    </div>
  );
}

export function QuizHistory({ history }: { history: NonNullable<YouState["quiz"]>["history"] }) {
  return (
    <ol className="practice-rounds">
      {history.map((a, i) => (
        <li key={i}>
          <span>{a.correct ? "✓" : "✗"} {a.name}</span>
          <span className="muted">{a.pickedId === null ? "time's up" : a.correct ? secs(a.ms) : "wrong country"}</span>
          <strong>{fmt(a.score)}</strong>
        </li>
      ))}
    </ol>
  );
}

const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
