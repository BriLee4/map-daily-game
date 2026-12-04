import type { PublicPlayer } from "../../shared/protocol";
import { navigate } from "../lib/router";

/**
 * Round countdown. It stays calm until 10 s, then gets louder in two steps so the end of a
 * round is hard to miss from the corner of an eye: "soon" (≤10 s) and "urgent" (≤5 s, inverted
 * chip whose digit thumps once a second). Screen readers hear 10 and 5 once each.
 */
export function Timer({ seconds, total }: { seconds: number; total: number }) {
  const pct = total > 0 ? Math.min(100, (seconds / total) * 100) : 0;
  const stage = seconds <= 5 ? "urgent" : seconds <= 10 ? "soon" : "";
  const say = seconds === 10 || seconds === 5 ? `${seconds} seconds left` : seconds === 0 ? "Time's up" : "";
  return (
    <div className={`timer ${stage}`} role="timer" aria-label={`${seconds} seconds left`}>
      <svg viewBox="0 0 36 36" aria-hidden="true">
        <circle className="timer-track" cx="18" cy="18" r="15.9" />
        <circle className="timer-fill" cx="18" cy="18" r="15.9" strokeDasharray={`${pct} 100`} />
      </svg>
      {/* keyed on the value so the urgent "thump" replays every second */}
      <span key={stage === "urgent" ? seconds : "n"} aria-hidden="true">{seconds}</span>
      <span className="sr-only" aria-live="assertive">{say}</span>
    </div>
  );
}

/** Thin bar along the bottom of the round header: shrinks with the clock, turns red at the end. */
export function TimeBar({ seconds, total }: { seconds: number; total: number }) {
  const frac = total > 0 ? Math.max(0, Math.min(1, seconds / total)) : 0;
  const stage = seconds <= 5 ? "urgent" : seconds <= 10 ? "soon" : "";
  return (
    <div className={`time-bar ${stage}`} aria-hidden="true">
      <div className="time-bar-fill" style={{ transform: `scaleX(${frac})` }} />
    </div>
  );
}

export function Leaderboard({
  players,
  highlightId,
  limit,
  roundScores,
  onKick,
}: {
  players: PublicPlayer[];
  highlightId?: string;
  limit?: number;
  roundScores?: Map<string, number>;
  onKick?: (p: PublicPlayer) => void;
}) {
  const ranked = rankPlayers(players);
  let rows = limit ? ranked.slice(0, limit) : ranked;
  // always include the highlighted player
  if (limit && highlightId && !rows.some((r) => r.p.id === highlightId)) {
    const me = ranked.find((r) => r.p.id === highlightId);
    if (me) rows = [...rows, me];
  }
  return (
    <ol className="leaderboard">
      {rows.map(({ p, rank }) => (
        <li key={p.id} className={p.id === highlightId ? "me" : ""}>
          <span className="rank">{rank}</span>
          <span className="name">
            <span className="avatar" aria-hidden="true">{p.avatar}</span> {p.name}
            {!p.connected && <span className="offline" title="Disconnected"> ·offline</span>}
          </span>
          {roundScores && <span className="delta">{roundScores.has(p.id) ? `+${fmt(roundScores.get(p.id)!)}` : "—"}</span>}
          <span className="score">{fmt(p.score)}</span>
          {onKick && (
            <button className="icon-btn" onClick={() => onKick(p)} aria-label={`Remove ${p.name}`} title="Remove">
              ×
            </button>
          )}
        </li>
      ))}
    </ol>
  );
}

export function rankPlayers(players: PublicPlayer[]) {
  const sorted = [...players].sort((a, b) => b.score - a.score);
  const out: { p: PublicPlayer; rank: number }[] = [];
  sorted.forEach((p, i) => out.push({ p, rank: i > 0 && sorted[i - 1].score === p.score ? out[i - 1].rank : i + 1 }));
  return out;
}

export const fmt = (n: number) => n.toLocaleString();
export const km = (n: number) => (n === 0 ? "Inside!" : `${n.toLocaleString()} km away`);

/**
 * Connection warning. On the student's round screen it sits inside the footer (`inline`), next to
 * the action it affects, instead of floating over the "Find X" prompt.
 */
export function ConnBadge({ status, inline }: { status: string; inline?: boolean }) {
  if (status === "open") return null;
  return (
    <div className={`conn-badge ${inline ? "inline" : ""}`} role="status">
      {status === "closed" ? "Disconnected" : "Connecting…"}
    </div>
  );
}

export function ordinal(n: number) {
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

/**
 * "Back to home" at the top left of a page: a full-size ghost button (44px tall), with a drawn
 * arrow, that is still a real link so middle-click and copy-link work.
 */
export function BackHome({ label = "Home" }: { label?: string }) {
  return (
    <a
      className="btn btn-ghost back-home"
      href="/"
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        navigate("/");
      }}
    >
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
        <path d="M14 8H3M7.5 3.5 3 8l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="square" />
      </svg>
      {label}
    </a>
  );
}
