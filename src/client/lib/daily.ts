import { useEffect, useState } from "react";
import { DAILY_ROUNDS, puzzleNumber, type DailyRecord } from "../../shared/daily";
import { MAX_SCORE, type Position } from "../../shared/geo";
import type { SoloRound } from "../components/SoloGame";
import { getJson, setJson } from "./storage";

// Daily challenge progress, kept on this device only. The home page uses this file, so nothing here
// may import the country shapes, the facts or the globe.

/** The latest puzzle started here. It keeps its own list of places, so an update can't change it mid-game. */
export interface DailyGame {
  n: number;
  ids: string[];
  rounds: SoloRound[];
}

const GAME_KEY = "gg-daily-game";
const HISTORY_KEY = "gg-daily-history";

// ---- reading: anything that isn't exactly the expected shape counts as missing

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isPuzzle = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 1;
const isScore = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= MAX_SCORE;
const isPosition = (v: unknown): v is Position =>
  Array.isArray(v) && v.length === 2 && v.every(Number.isFinite) && Math.abs(v[0]) <= 540 && Math.abs(v[1]) <= 90;

function isRound(v: unknown, id: string): v is SoloRound {
  if (!isObj(v) || v.id !== id || !isPosition(v.guess) || !isObj(v.result)) return false;
  const r = v.result;
  return isScore(r.score) && Number.isFinite(r.km) && (r.km as number) >= 0 && typeof r.inside === "boolean" && isPosition(r.nearest);
}

export function loadGame(): DailyGame | null {
  const g = getJson(GAME_KEY);
  if (!isObj(g) || !isPuzzle(g.n) || !Array.isArray(g.ids) || !Array.isArray(g.rounds)) return null;
  const { ids, rounds } = g;
  if (ids.length !== DAILY_ROUNDS || new Set(ids).size !== DAILY_ROUNDS || !ids.every((id) => typeof id === "string")) return null;
  if (rounds.length > DAILY_ROUNDS || !rounds.every((r, i) => isRound(r, ids[i]))) return null;
  return { n: g.n, ids, rounds };
}

export function loadHistory(): DailyRecord[] {
  const list = getJson(HISTORY_KEY);
  if (!Array.isArray(list)) return [];
  const byN = new Map<number, DailyRecord>();
  for (const r of list) {
    if (!isObj(r) || !isPuzzle(r.n) || byN.has(r.n)) continue;
    if (Array.isArray(r.scores) && r.scores.length === DAILY_ROUNDS && r.scores.every(isScore)) byN.set(r.n, { n: r.n, scores: r.scores });
  }
  return [...byN.values()].sort((a, b) => a.n - b.n);
}

// ---- writing

/**
 * Saves the rounds answered so far. False when another tab is already as far on in the same puzzle
 * (or has finished it): its guesses came first, so they stand.
 */
export function saveGame(game: DailyGame): boolean {
  if (loadHistory().some((r) => r.n === game.n)) return false;
  const saved = loadGame();
  if (saved?.n === game.n && saved.rounds.length >= game.rounds.length) return false;
  // finishing yesterday's puzzle in an old tab must not wipe today's
  if (!saved || saved.n <= game.n || saved.n > puzzleNumber(new Date())) setJson(GAME_KEY, game);
  return true;
}

/** Adds a finished puzzle to the history, once, and returns the new history. */
export function recordResult(game: DailyGame): DailyRecord[] {
  const history = loadHistory();
  if (history.some((r) => r.n === game.n)) return history;
  const next = [...history, { n: game.n, scores: game.rounds.map((r) => r.result.score) }].sort((a, b) => a.n - b.n);
  setJson(HISTORY_KEY, next);
  return next;
}

/** Calls back when another tab changes the daily progress, or this one comes back into view. */
export function onDailyChange(fn: () => void): () => void {
  const on = (e: StorageEvent) => { if (e.key === null || e.key === GAME_KEY || e.key === HISTORY_KEY) fn(); };
  window.addEventListener("storage", on);
  window.addEventListener("pageshow", fn);
  return () => {
    window.removeEventListener("storage", on);
    window.removeEventListener("pageshow", fn);
  };
}

/** The current time, refreshed on a timer and when the page wakes up. */
export function useNow(everyMs: number): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () => setNow(new Date());
    const t = setInterval(tick, everyMs);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [everyMs]);
  return now;
}
