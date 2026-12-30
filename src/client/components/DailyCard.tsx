import { useEffect, useState } from "react";
import { brokenStreak, currentStreak, DAILY_MAX, DAILY_ROUNDS, dailyTotal, puzzleNumber, puzzleStart } from "../../shared/daily";
import { loadGame, loadHistory, onDailyChange, useNow } from "../lib/daily";
import { navigate } from "../lib/router";
import { fmt } from "./bits";

/** The home page's headline: today's challenge and how far this player has got with it. */
export function DailyCard() {
  const now = useNow(20_000);
  const n = puzzleNumber(now);
  const [saved, setSaved] = useState(load);
  useEffect(() => onDailyChange(() => setSaved(load())), []);

  const record = saved.history.find((r) => r.n === n);
  const answered = saved.game?.n === n ? saved.game.rounds.length : 0;
  const streak = currentStreak(saved.history, n);
  const broken = brokenStreak(saved.history, n);

  return (
    <section className={`card daily-card ${record ? "done" : ""}`} aria-labelledby="daily-title">
      <h2 id="daily-title">Daily Challenge</h2>
      <p className="daily-date"><strong>#{n}</strong> · {puzzleStart(n).toLocaleDateString("en", { weekday: "short", day: "numeric", month: "short" })}</p>
      {record
        ? <p><strong className="daily-score">{fmt(dailyTotal(record))}</strong> out of {fmt(DAILY_MAX)}</p>
        : answered > 0
          ? <p>{answered} of {DAILY_ROUNDS} done. Pick up where you left off.</p>
          : <p>5 places, one try. Everyone gets the same ones.</p>}
      {streak > 0 && <p className="daily-streak"><span aria-hidden="true">🔥</span> {streak}-day streak{record ? "" : ". Play today to keep it."}</p>}
      {broken > 1 && !record && <p className="daily-streak">Your {broken}-day streak ended. Start a new one today.</p>}
      <a className={`btn btn-lg ${record ? "" : "btn-primary"}`} href="/daily" onClick={(e) => { e.preventDefault(); navigate("/daily"); }}>
        {record ? "See my result" : answered > 0 ? "Keep going" : "Play today's challenge"}
      </a>
      {record && <p className="muted">Next puzzle in {timeLeft(puzzleStart(n + 1).getTime() - now.getTime())}</p>}
    </section>
  );
}

const load = () => ({ game: loadGame(), history: loadHistory() });

function timeLeft(ms: number): string {
  const min = Math.max(1, Math.ceil(ms / 60_000));
  return min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`;
}
