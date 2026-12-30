import { useLayoutEffect, useRef, useState } from "react";
import type { PublicPlayer } from "../../shared/protocol";
import { reducedMotion } from "../lib/motion";

export function Timer({ seconds, total, paused = false }: { seconds: number; total: number; paused?: boolean }) {
  const pct = total > 0 ? Math.min(100, (seconds / total) * 100) : 0;
  const urgent = !paused && seconds <= 5;
  return (
    <div className={`timer ${urgent ? "urgent" : ""} ${paused ? "paused" : ""}`} role="timer" aria-label={`${paused ? "Paused, " : ""}${seconds} seconds left`}>
      <svg viewBox="0 0 36 36" aria-hidden="true">
        <circle className="timer-track" cx="18" cy="18" r="15.9" />
        <circle className="timer-fill" cx="18" cy="18" r="15.9" strokeDasharray={`${pct} 100`} />
      </svg>
      <span>{seconds}</span>
    </div>
  );
}

/** Counts up to a number it is given, starting from the last one it showed. The text is set directly, so a
 * leaderboard of 60 doesn't re-render on every frame. */
export function CountUp({ value, from = 0 }: { value: number; from?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef(from);
  useLayoutEffect(() => {
    const el = ref.current!;
    const start = shown.current;
    const show = (n: number) => { shown.current = n; el.textContent = fmt(n); };
    if (start === value || reducedMotion()) return show(value);
    show(start);
    const begun = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const k = Math.max(0, Math.min(1, (now - begun) / 700));
      show(Math.round(start + (value - start) * (1 - (1 - k) ** 3)));
      if (k < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <span ref={ref} className="count-up">{fmt(value)}</span>;
}

/**
 * For a button that appears where the one just pressed was: the second half of a double click, or a key
 * that is still held down, must not press this one too.
 */
export function FollowUpButton({ onClick, ...rest }: Omit<React.ComponentProps<"button">, "onClick"> & { onClick: () => void }) {
  const [shownAt] = useState(() => performance.now());
  return (
    <button
      autoFocus
      {...rest}
      onKeyDown={(e) => { if (e.repeat && (e.key === "Enter" || e.key === " ")) e.preventDefault(); }}
      onClick={(e) => { if (e.detail < 2 || performance.now() - shownAt > 500) onClick(); }}
    />
  );
}

export function Leaderboard({ players, highlightId, limit, roundScores }: {
  players: PublicPlayer[];
  highlightId?: string;
  limit?: number;
  /** points from the round just played; the board then opens as it was before and moves into place */
  roundScores?: Map<string, number>;
}) {
  const ranked = rankPlayers(players);
  let rows = limit ? ranked.slice(0, limit) : ranked;
  // always include the highlighted player
  if (limit && highlightId && !rows.some((r) => r.p.id === highlightId)) {
    const me = ranked.find((r) => r.p.id === highlightId);
    if (me) rows = [...rows, me];
  }

  const list = useRef<HTMLOListElement>(null);
  const before = (p: PublicPlayer) => p.score - (roundScores?.get(p.id) ?? 0);
  const shownOrder = useRef<string[]>(undefined);
  shownOrder.current ??= [...rows].sort((a, b) => before(b.p) - before(a.p)).map((r) => r.p.id);
  const order = rows.map((r) => r.p.id);
  useLayoutEffect(() => {
    const old = shownOrder.current!;
    shownOrder.current = order;
    if (reducedMotion()) return;
    const items = [...list.current!.children] as HTMLElement[];
    items.forEach((el, i) => {
      const from = items[old.indexOf(order[i])];
      if (!from || from === el) return;
      el.animate([{ transform: `translateY(${from.offsetTop - el.offsetTop}px)` }, { transform: "none" }], { duration: 600, delay: 250, easing: "ease-in-out", fill: "backwards" });
    });
  }, [order.join()]);

  return (
    <ol className="leaderboard" ref={list}>
      {rows.map(({ p, rank }) => (
        <li key={p.id} className={p.id === highlightId ? "me" : ""}>
          <span className="rank">{rank}</span>
          <span className="name">
            <span className="avatar" aria-hidden="true">{p.avatar}</span> {p.name}
            {!p.connected && <span className="offline" title="Disconnected"> ·offline</span>}
          </span>
          {roundScores && (roundScores.has(p.id)
            ? <span className="delta">+{fmt(roundScores.get(p.id)!)}</span>
            : <span className="delta none">no guess</span>)}
          <span className="score">{roundScores ? <CountUp value={p.score} from={before(p)} /> : fmt(p.score)}</span>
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

export function ConnBadge({ status }: { status: string }) {
  if (status === "open") return null;
  return <div className="conn-badge">{status === "closed" ? "Disconnected" : "Connecting…"}</div>;
}

export function ordinal(n: number) {
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
