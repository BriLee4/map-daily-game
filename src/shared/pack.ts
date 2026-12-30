// Compact, lossless form of countries.json for the browser (about a quarter of the gzip size).
// Written by scripts/pack-countries.mjs, which also explains why it is safe; read here.
//
// `shapes` is one string of whole numbers. For each country: how many polygons; for each polygon how
// many rings; for each ring how many points, then runs of points until the ring is full:
//   run = count * 3 + 0, then a (dlng, dlat) step from the previous point for each point
//   run = count * 3 + 1 or 2, then how far back: copy points already read, forwards (1) or backwards (2)
// Neighbours share their border, so the second country to use one copies it: no gaps, no slivers.

import type { CountryGeometry, Position } from "./geo.ts";

export interface PackedCountries {
  continents: string[];
  /** id, name, index into continents, in the random pool (0/1), label lng, label lat */
  countries: [string, string, number, number, number, number][];
  shapes: string;
}

/** Coordinates are stored in hundredths of a degree, the precision countries.json already has. */
export const UNITS = 100;

/** Printable characters that need no escaping in JSON. */
export const ALPHABET = Array.from({ length: 92 }, (_, i) => String.fromCharCode(35 + i)).filter((c) => c !== "\\").join("");
/** Digits below this end a number; the rest mean "more to come", so most steps take one character. */
export const LAST = 60;

export function unpackCountries(packed: PackedCountries) {
  const digit = new Uint8Array(128);
  for (let i = 0; i < ALPHABET.length; i++) digit[ALPHABET.charCodeAt(i)] = i;
  const more = ALPHABET.length - LAST;
  let at = 0;
  const num = () => {
    let n = 0, unit = 1;
    for (;;) {
      const d = digit[packed.shapes.charCodeAt(at++)];
      n += d * unit;
      if (d < LAST) return n;
      unit *= more;
    }
  };
  const signed = () => { const n = num(); return n % 2 ? -(n + 1) / 2 : n / 2; };

  const seen: Position[] = [];
  let x = 0, y = 0;
  const readRing = (): Position[] => {
    const start = seen.length, end = start + num();
    while (seen.length < end) {
      const head = num(), kind = head % 3;
      const count = (head - kind) / 3;
      if (kind === 0) {
        for (let k = 0; k < count; k++) seen.push([(x += signed()) / UNITS, (y += signed()) / UNITS]);
      } else {
        const from = seen.length - num(), dir = kind === 1 ? 1 : -1;
        for (let k = 0; k < count; k++) seen.push([...seen[from + k * dir]]);
        const last = seen[seen.length - 1];
        x = Math.round(last[0] * UNITS);
        y = Math.round(last[1] * UNITS);
      }
    }
    return seen.slice(start);
  };
  const list = <T>(read: () => T): T[] => Array.from({ length: num() }, read);

  return {
    type: "FeatureCollection" as const,
    features: packed.countries.map(([id, name, continent, pool, lx, ly]) => {
      const polygons = list(() => list(readRing));
      const geometry: CountryGeometry = polygons.length === 1
        ? { type: "Polygon", coordinates: polygons[0] }
        : { type: "MultiPolygon", coordinates: polygons };
      return {
        type: "Feature" as const,
        properties: { id, name, continent: packed.continents[continent], pool: pool === 1, lx, ly },
        geometry,
      };
    }),
  };
}
