import { parseMisses, updateMisses } from "../../shared/practice";
import { getJson, setJson } from "./storage";

// Countries to review, kept on this device only. The rules are in shared/practice.ts.
const KEY = "gg-misses";

export const getMisses = (): string[] => parseMisses(getJson(KEY));

/** Call once per answered round, never for rounds restored from a saved game. */
export function recordGuess(id: string, km: number, hinted: boolean) {
  setJson(KEY, updateMisses(getMisses(), id, km, hinted));
}
