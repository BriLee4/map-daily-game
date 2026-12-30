import { getFacts } from "../../shared/facts";
import { haversineKm, type CountryGeometry, type Position } from "../../shared/geo";
import { isUsState, LEGACY_USA, US_REGION } from "../../shared/pool";
import { allCountries, getCountry } from "./countries";

/** Name of a neighbour. Countries list the United States as one, though the map only has its states. */
export const placeName = (id: string) => (id === LEGACY_USA ? US_REGION : getCountry(id)?.properties.name ?? id);

/** Neighbour ids, best-known first. A state's fellow states come before Canada and Mexico. */
export function knownNeighbours(id: string): string[] {
  const rank = (n: string) => (n === LEGACY_USA ? 1 : getFacts(n)?.difficulty ?? 3) + (isUsState(id) && !isUsState(n) ? 3 : 0);
  return [...(getFacts(id)?.neighbours ?? [])].sort((a, b) => rank(a) - rank(b));
}

/** "the Netherlands", "Spain": names that need an article inside a sentence. */
export const withThe = (name: string) =>
  /^(United |Netherlands|Philippines|Gambia|Bahamas|Maldives|Comoros|Seychelles)|Republic| Islands$/.test(name) ? `the ${name}` : name;

/** Distance to the nearest corner of a border: close enough for comparing countries, right across any ocean. */
function cornerKm(from: Position, g: CountryGeometry): number {
  let best = Infinity;
  for (const [ring] of g.type === "Polygon" ? [g.coordinates] : g.coordinates)
    for (const p of ring) best = Math.min(best, haversineKm(from, p));
  return best;
}

/** One clue: the best-known neighbour, or for places without one, the closest country over the water. */
export function hintFor(id: string): string {
  const { continent, lx, ly } = getCountry(id)!.properties;
  const [neighbour] = knownNeighbours(id);
  if (neighbour) return `It shares a border with ${withThe(placeName(neighbour))}.`;
  let near = "", best = Infinity;
  for (const { properties: p, geometry } of allCountries()) {
    if (!p.pool || p.id === id || (isUsState(id) && isUsState(p.id))) continue;
    const km = cornerKm([lx, ly], geometry);
    if (km < best) [near, best] = [isUsState(p.id) ? US_REGION : p.name, km];
  }
  return `It is in ${withThe(continent)}. The closest country is ${withThe(near)}.`;
}
