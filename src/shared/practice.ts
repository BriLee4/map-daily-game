import { LEGACY_USA } from "./pool.ts";

// Rules for solo learning: which countries to review, what a hint costs, how a practice set is picked.

/**
 * A guess more than this far from the border is a miss. 500 km is roughly "a different part of the
 * continent", so a near neighbour in Europe or West Africa is not held against anyone.
 */
export const MISS_KM = 500;

/** A hint costs this share of the round's points. */
export const HINT_COST = 0.25;
export const withHint = (score: number) => Math.round(score * (1 - HINT_COST));

/**
 * The review list after one guess, oldest miss first:
 * - more than MISS_KM away: the country goes on the list (to the end, if it was there already)
 * - inside the country without a hint: it comes off
 * - anything in between, or right with a hint: no change
 */
export function updateMisses(misses: string[], id: string, km: number, hinted = false): string[] {
  const others = misses.filter((m) => m !== id);
  if (km > MISS_KM) return [...others, id];
  if (km === 0 && !hinted) return others;
  return misses;
}

/** Stored review list, or an empty one if the data is damaged. Drops the old whole-country US id. */
export function parseMisses(stored: unknown): string[] {
  if (!Array.isArray(stored)) return [];
  return [...new Set(stored.filter((v): v is string => typeof v === "string" && /^([A-Z0-9]{3}|US-[A-Z]{2})$/.test(v) && v !== LEGACY_USA))];
}

export function shuffled<T>(list: T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Round counts to offer when only `available` countries match: the usual ones that fit, then all of them. */
export function roundOptions(available: number, usual: number[]): number[] {
  const fit = usual.filter((n) => n <= available);
  return fit.length === usual.length || fit.includes(available) ? fit : [...fit, available];
}
