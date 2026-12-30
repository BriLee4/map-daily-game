// Which countries a random game can draw from.
import type { Difficulty } from "./facts";
import { collapseStates, US_REGION } from "./pool.ts";

export interface PoolFilter {
  /** null = whole world, where all the US states together take one place (see collapseStates) */
  continent: string | null;
  /** null = any difficulty */
  difficulty: Difficulty | null;
}

/** How many countries there are per continent and difficulty; sent to the "New game" form. */
export type PoolCounts = Record<string, Record<Difficulty, number>>;

export interface PoolCountry {
  id: string;
  continent: string;
  difficulty: Difficulty;
}

/** The ids a game with this filter draws from. `random` picks the US state for whole-world games. */
export function filterPool(pool: PoolCountry[], f: PoolFilter, random: () => number): string[] {
  const ids = pool
    .filter((c) => (!f.continent || c.continent === f.continent) && (!f.difficulty || c.difficulty === f.difficulty))
    .map((c) => c.id);
  return f.continent ? ids : collapseStates(ids, random);
}

export function countPool(pool: PoolCountry[]): PoolCounts {
  const counts: PoolCounts = {};
  for (const c of pool) (counts[c.continent] ??= { 1: 0, 2: 0, 3: 0 })[c.difficulty]++;
  return counts;
}

/** Same answer as filterPool(...).length, from the counts alone. */
export function countMatches(counts: PoolCounts, f: PoolFilter): number {
  let n = 0;
  for (const [continent, by] of Object.entries(counts))
    if (!f.continent || f.continent === continent) {
      const here = f.difficulty ? by[f.difficulty] : by[1] + by[2] + by[3];
      n += !f.continent && continent === US_REGION ? Math.min(here, 1) : here;
    }
  return n;
}
