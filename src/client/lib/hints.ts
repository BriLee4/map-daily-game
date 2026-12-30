import { getFacts } from "../../shared/facts";
import { nearestBorderPoint } from "../../shared/geo";
import { allCountries, getCountry } from "./countries";

/** Neighbour ids, best-known countries first. */
export function knownNeighbours(id: string): string[] {
  const level = (n: string) => getFacts(n)?.difficulty ?? 3;
  return [...(getFacts(id)?.neighbours ?? [])].sort((a, b) => level(a) - level(b));
}

/** One clue: the best-known neighbour, or for countries without one, the closest country over the water. */
export function hintFor(id: string): string {
  const { continent, lx, ly } = getCountry(id)!.properties;
  const [neighbour] = knownNeighbours(id);
  if (neighbour) return `It shares a border with ${getCountry(neighbour)!.properties.name}.`;
  let near = "", best = Infinity;
  for (const c of allCountries()) {
    if (!c.properties.pool || c.properties.id === id) continue;
    const { km } = nearestBorderPoint([lx, ly], c.geometry);
    if (km < best) [near, best] = [c.properties.name, km];
  }
  return `It is in ${continent}. The closest country is ${near}.`;
}
