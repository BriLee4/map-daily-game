/** Looks random, but stays the same when the page re-renders. */
const spread = (i: number, salt: number) => Math.abs(Math.sin(i * 12.9898 + salt) * 43758.5453) % 1;

/** A short burst of square confetti. Pure CSS (see polish.css), and nothing at all with reduced motion. */
export function Confetti() {
  return (
    <div className="confetti" aria-hidden="true">
      {Array.from({ length: 36 }, (_, i) => (
        <i key={i} style={{ left: `${spread(i, 1) * 100}%`, animationDelay: `${1.1 + spread(i, 2) * 0.7}s`, animationDuration: `${1.6 + spread(i, 3)}s` }} />
      ))}
    </div>
  );
}
