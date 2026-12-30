// The United States is quizzed as its 50 states, never as one country. State ids look like "US-TX"
// and their `continent` is "United States", so a region list or filter picks them up on its own.

/** The old whole-country id: still found in past games and saved sets, but no longer playable. */
export const LEGACY_USA = "USA";
export const US_REGION = "United States";
export const isUsState = (id: string) => id.startsWith("US-");

/**
 * For mixed (whole world) draws: all the states together take the one place the country used to
 * have, so they don't make up a fifth of every game. `random` returns a number in [0, 1).
 * Not for games that are only about the United States.
 */
export function collapseStates(ids: string[], random: () => number): string[] {
  const states = ids.filter(isUsState);
  if (states.length === 0) return ids;
  const chosen = states[Math.floor(random() * states.length)];
  return ids.filter((id) => !isUsState(id) || id === chosen);
}
