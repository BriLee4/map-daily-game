import factsData from "./facts.json" with { type: "json" };

/** 1 = widely known, 2 = medium, 3 = small or rarely taught */
export type Difficulty = 1 | 2 | 3;

export interface CountryFacts {
  /** null where there is none to show (territories, disputed capitals) */
  capital: string | null;
  /** ISO 3166-1 alpha-2, for the flag */
  iso2: string | null;
  /** ids of countries sharing a land border */
  neighbours: string[];
  difficulty: Difficulty;
}

const FACTS = factsData as unknown as Record<string, CountryFacts>;

export const getFacts = (id: string): CountryFacts | undefined => FACTS[id];
