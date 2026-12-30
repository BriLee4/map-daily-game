// The daily challenge: which puzzle belongs to a date, which places are in it, and streaks.
// Pure and integer-only where it matters, so every browser works out the same puzzle without a server.

import type { Difficulty } from "./facts.ts";
import { collapseStates, isUsState, LEGACY_USA } from "./pool.ts";

/** Puzzle #1 (month is 0-based, as in Date). */
const FIRST = { y: 2026, m: 11, d: 30 };
const DAY_MS = 86_400_000;
/** Difficulty of each round: easy to hard. */
const ROUNDS: Difficulty[] = [1, 1, 2, 2, 3];
export const DAILY_ROUNDS = ROUNDS.length;
export const DAILY_MAX = DAILY_ROUNDS * 5000;
/** A place rests this many puzzles before it can come back. Easy ones are fewer, so they rest less. */
export const REST: Record<Difficulty, number> = { 1: 16, 2: 24, 3: 30 };
/** After any US state, no state at all for this many puzzles: together they show up about as often as one country. */
export const STATE_REST = 30;
/** Puzzles are worked out from #1 forward, so a clock set thousands of years ahead must not hang the page. */
const MAX_PUZZLE = 36_500;

/**
 * Puzzle number for the player's local calendar date. Counts whole days in UTC, so clock changes
 * never skip or repeat a puzzle. Before #1 (a wrong clock) it stays at #1.
 */
export function puzzleNumber(now: Date): number {
  const days = (Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(FIRST.y, FIRST.m, FIRST.d)) / DAY_MS;
  return Math.min(MAX_PUZZLE, Math.max(1, days + 1 || 1));
}

/** Local midnight (or the day's first moment) when puzzle `n` begins. */
export const puzzleStart = (n: number): Date => new Date(FIRST.y, FIRST.m, FIRST.d + n - 1);

// ---- picking the places

export interface DailyPlace {
  id: string;
  continent: string;
  difficulty: Difficulty;
}

/** mulberry32: small seeded generator using only 32-bit integer maths. */
function rng(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
}

/** US states count as North America when spreading a day over the continents. */
const area = (p: DailyPlace) => (isUsState(p.id) ? "North America" : p.continent);

/**
 * The places of puzzle `n`, easy to hard, from at least four continents, with at most one US state.
 * Replays every puzzle since #1 (a few ms even years from now) so recent places can rest.
 * Changing the pool or a place's difficulty reshuffles puzzles, so saved games keep their own ids.
 */
export const dailyPlaces = (n: number, pool: DailyPlace[]): string[] => dailySchedule(Math.min(n, MAX_PUZZLE), pool).at(-1)!;

/** Every puzzle from #1 to `days`, in order. */
export function dailySchedule(days: number, pool: DailyPlace[]): string[][] {
  const sorted = pool
    .filter((p) => p.id !== LEGACY_USA)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)); // not localeCompare: it varies by browser
  const tiers = new Map(([1, 2, 3] as const).map((d) => [d, sorted.filter((p) => p.difficulty === d)]));
  const lastUsed = new Map<string, number>();
  let lastState = -Infinity;
  const schedule: string[][] = [];
  for (let day = 1; day <= days; day++) {
    const rand = rng(Math.imul(day, 0x9e3779b1));
    const today: DailyPlace[] = [];
    for (const difficulty of ROUNDS) {
      const tier = tiers.get(difficulty)!.filter((p) => !today.includes(p) && !(isUsState(p.id) && today.some((t) => isUsState(t.id))));
      const rested = tier.filter((p) => day - (lastUsed.get(p.id) ?? -Infinity) > REST[difficulty] && !(isUsState(p.id) && day - lastState <= STATE_REST));
      // One continent may appear twice, but only one: that leaves at least four a day.
      const seen = new Set(today.map(area));
      const fresh = rested.filter((p) => seen.size === today.length || !seen.has(area(p)));
      const from = [fresh, rested, tier].find((l) => l.length > 0);
      if (!from) continue;
      // All the states share one ticket in the draw, as the whole country would.
      const ids = collapseStates(from.map((p) => p.id), () => rand() / 2 ** 32);
      const id = ids[rand() % ids.length];
      today.push(from.find((p) => p.id === id)!);
      lastUsed.set(id, day);
      if (isUsState(id)) lastState = day;
    }
    schedule.push(today.map((p) => p.id));
  }
  return schedule;
}

// ---- results

export interface DailyRecord {
  /** puzzle number */
  n: number;
  /** points for each round */
  scores: number[];
}
export const dailyTotal = (r: DailyRecord) => r.scores.reduce((s, x) => s + x, 0);

/** Consecutive puzzles finished up to `today`. Not having played today yet doesn't break it. */
export function currentStreak(history: DailyRecord[], today: number): number {
  const played = new Set(history.map((r) => r.n));
  let n = played.has(today) ? today : today - 1;
  let run = 0;
  while (played.has(n--)) run++;
  return run;
}

export function bestStreak(history: DailyRecord[]): number {
  const played = new Set(history.map((r) => r.n));
  let best = 0;
  for (const start of played) {
    if (played.has(start - 1)) continue;
    let run = 1;
    while (played.has(start + run)) run++;
    best = Math.max(best, run);
  }
  return best;
}

/** Length of the streak that a missed day ended, or 0 if there is a live one (or never was one). */
export function brokenStreak(history: DailyRecord[], today: number): number {
  if (currentStreak(history, today) > 0) return 0;
  const past = history.filter((r) => r.n < today).map((r) => r.n);
  return past.length ? currentStreak(history, Math.max(...past)) : 0;
}

/** Same colour steps as the dots on the map. */
export type Band = "hit" | "near" | "far" | "miss";
export const scoreBand = (score: number): Band => (score >= 5000 ? "hit" : score >= 3500 ? "near" : score >= 1500 ? "far" : "miss");
const SQUARE: Record<Band, string> = { hit: "🟩", near: "🟨", far: "🟧", miss: "🟥" };

/** What gets shared: no place names, so it spoils nothing. */
export function shareText(r: DailyRecord, streak: number, url: string): string {
  const pts = (x: number) => x.toLocaleString("en-US");
  return [
    `Geo Map Quiz Daily #${r.n}`,
    `${r.scores.map((s) => SQUARE[scoreBand(s)]).join("")} ${pts(dailyTotal(r))}/${pts(DAILY_MAX)}`,
    ...(streak > 1 ? [`🔥 ${streak}-day streak`] : []),
    url,
  ].join("\n");
}

/** "5:03:09" */
export function countdown(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const two = (x: number) => String(x).padStart(2, "0");
  return `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}
