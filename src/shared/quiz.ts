// Quiz mode scoring, shared by the Worker (authoritative) and the client (display).

/** Points for a correct answer given instantly. */
export const QUIZ_MAX = 1000;
/** A correct answer is always worth at least this much; the rest is the speed bonus. */
export const QUIZ_BASE = 500;

/**
 * Correct answers score QUIZ_BASE plus a speed bonus that falls linearly from
 * (QUIZ_MAX - QUIZ_BASE) at 0 s to nothing when the question's time runs out.
 * Wrong answers and timeouts score 0: in quiz mode only clicking the country itself counts.
 */
export function quizScore(correct: boolean, ms: number, limitMs: number): number {
  if (!correct) return 0;
  const left = limitMs > 0 ? Math.max(0, Math.min(1, 1 - ms / limitMs)) : 0;
  return QUIZ_BASE + Math.round((QUIZ_MAX - QUIZ_BASE) * left);
}
