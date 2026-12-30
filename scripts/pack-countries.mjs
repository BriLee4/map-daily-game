// Packs src/shared/countries.json (used by the Worker for scoring) into src/shared/countries.packed.json,
// the smaller file browsers download. Nothing is simplified: the result is unpacked again here and must
// match countries.json exactly, so the globe and the scoring can never disagree about a border.
// Run: npm run data:pack (also the last step of npm run data)
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { ALPHABET, LAST, UNITS, unpackCountries } from "../src/shared/pack.ts";

const text = readFileSync(new URL("../src/shared/countries.json", import.meta.url), "utf8");
const source = JSON.parse(text);

let shapes = "";
function num(n) {
  const more = ALPHABET.length - LAST;
  while (n >= LAST) {
    n -= LAST;
    shapes += ALPHABET[LAST + (n % more)];
    n = Math.floor(n / more);
  }
  shapes += ALPHABET[n];
}
const signed = (n) => num(n < 0 ? -2 * n - 1 : 2 * n);

const MIN_COPY = 4; // shorter runs cost more to point at than to spell out
const seen = []; // every point so far, as whole numbers
const where = new Map(); // "x,y" -> indexes in seen
let last = [0, 0];

/** Longest run of already written points that matches `ring` from `i`, in either direction. */
function longestCopy(ring, i) {
  let best = { count: 0 };
  for (const from of where.get(ring[i].join()) ?? []) {
    for (const dir of [1, -1]) {
      let count = 0;
      for (; i + count < ring.length; count++) {
        const p = seen[from + dir * count], q = ring[i + count];
        if (!p || p[0] !== q[0] || p[1] !== q[1]) break;
      }
      if (count > best.count) best = { count, from, dir };
    }
  }
  return best.count >= MIN_COPY ? best : null;
}

function writeRing(coords) {
  const ring = coords.map((p) => p.map((v) => Math.round(v * UNITS)));
  const start = seen.length;
  num(ring.length);
  let fresh = [];
  const flush = () => {
    if (!fresh.length) return;
    num(fresh.length * 3);
    for (const p of fresh) { signed(p[0] - last[0]); signed(p[1] - last[1]); last = p; }
    fresh = [];
  };
  for (let i = 0; i < ring.length;) {
    const copy = longestCopy(ring, i);
    if (!copy) { fresh.push(ring[i++]); continue; }
    flush();
    num(copy.count * 3 + (copy.dir === 1 ? 1 : 2));
    num(start + i - copy.from);
    i += copy.count;
    last = ring[i - 1];
  }
  flush();
  for (const p of ring) {
    const key = p.join();
    if (!where.has(key)) where.set(key, []);
    where.get(key).push(seen.length);
    seen.push(p);
  }
}

const continents = [...new Set(source.features.map((f) => f.properties.continent))];
const countries = [];
for (const { properties: p, geometry: g } of source.features) {
  countries.push([p.id, p.name, continents.indexOf(p.continent), p.pool ? 1 : 0, p.lx, p.ly]);
  const polygons = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
  num(polygons.length);
  for (const rings of polygons) {
    num(rings.length);
    rings.forEach(writeRing);
  }
}

const packed = { continents, countries, shapes };
assert.deepStrictEqual(unpackCountries(packed), source, "packing changed the map");
const out = JSON.stringify(packed);
writeFileSync(new URL("../src/shared/countries.packed.json", import.meta.url), out);
const kb = (s) => `${Math.round(s.length / 1000)} KB (${Math.round(gzipSync(s).length / 1000)} KB gzip)`;
console.log(`packed ${countries.length} countries and states: ${kb(text)} -> ${kb(out)}`);
