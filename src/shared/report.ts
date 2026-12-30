// The teacher's after-game report: how the class did on each country.

/**
 * One player's result for one round, as stored in game_players.round_scores (a JSON array).
 * null means this player didn't guess. When nobody has a result for a round, `none` says why; games
 * saved before that was added only have null.
 */
export type RoundEntry = { score: number; km: number } | { none: "skipped" | "notPlayed" | "nobody" } | null;

export interface RoundReport {
  round: number; // 1-based
  countryId: string;
  country: string;
  status: "played" | "skipped" | "notPlayed";
  players: number;
  /** how many got it right (0 km) */
  correct: number;
  noAnswer: number;
  /** over the guesses that were made; null when there were none */
  avgKm: number | null;
  /** over the whole class: no answer counts as 0 points */
  avgScore: number;
}

/** Per-country class results, hardest first; skipped and unplayed rounds come last. */
export function buildReport(countries: { id: string; name: string }[], players: RoundEntry[][]): RoundReport[] {
  const rounds = countries.map((_, i) => players.map((p) => p[i] ?? null));
  const lastWithResult = rounds.findLastIndex((r) => r.some((e) => e !== null));
  const report = countries.map((c, i): RoundReport => {
    const entries = rounds[i];
    const scored = entries.filter(isScored);
    const reason = entries.find(hasReason)?.none;
    // Older games don't say why a round is empty. At the end of the list it almost always means the
    // teacher ended the game early, so don't call it the hardest country.
    const status = reason === "skipped" ? "skipped" : reason === "notPlayed" || i > lastWithResult ? "notPlayed" : "played";
    return {
      round: i + 1,
      countryId: c.id,
      country: c.name,
      status,
      players: players.length,
      correct: scored.filter((e) => e.km === 0).length,
      noAnswer: status === "played" ? entries.length - scored.length : 0,
      avgKm: scored.length ? Math.round(sum(scored.map((e) => e.km)) / scored.length) : null,
      avgScore: scored.length ? Math.round(sum(scored.map((e) => e.score)) / entries.length) : 0,
    };
  });
  const order = { played: 0, skipped: 1, notPlayed: 2 };
  return report.sort(
    (a, b) =>
      order[a.status] - order[b.status] ||
      (a.status === "played" ? a.avgScore - b.avgScore || (b.avgKm ?? Infinity) - (a.avgKm ?? Infinity) || 0 : 0) ||
      a.round - b.round,
  );
}

/** Countries worth playing again: the harder half of the game, without any that everybody got right. */
export function hardestIds(report: RoundReport[]): string[] {
  const played = report.filter((r) => r.status === "played");
  return played
    .slice(0, Math.max(3, Math.ceil(played.length / 2)))
    .filter((r) => r.correct < r.players)
    .map((r) => r.countryId);
}

export const isScored = (e: RoundEntry): e is { score: number; km: number } => e !== null && "score" in e;
const hasReason = (e: RoundEntry): e is { none: "skipped" | "notPlayed" | "nobody" } => e !== null && "none" in e;
const sum = (a: number[]) => a.reduce((s, n) => s + n, 0);
