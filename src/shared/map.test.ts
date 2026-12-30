import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { haversineKm, type Position } from "./geo.ts";
import { unpackCountries } from "./pack.ts";
import { viewAround, zoomFor } from "./view.ts";

const read = (name: string) => JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"));
const countries = read("./countries.json");

test("the browser's map is exactly the Worker's map (if not: npm run data:pack)", () => {
  assert.deepStrictEqual(unpackCountries(read("./countries.packed.json")), countries);
});

const region = (continent: string): Position[] =>
  countries.features
    .filter((f: any) => f.properties.pool && f.properties.continent === continent)
    .map((f: any) => [f.properties.lx, f.properties.ly]);

test("Oceania's view sits in the Pacific and holds every country", () => {
  const points = region("Oceania");
  const view = viewAround(points)!;
  assert.ok(Math.abs(view.center[0]) > 140, `centre ${view.center}`);
  assert.ok(view.radiusKm < 5500, `radius ${view.radiusKm}`);
  for (const p of points) assert.ok(haversineKm(view.center, p) <= view.radiusKm + 1);
});

test("views handle one point and none", () => {
  assert.equal(viewAround([]), null);
  const one = viewAround([[30, 40]])!;
  assert.ok(haversineKm(one.center, [30, 40]) < 1);
  assert.equal(zoomFor(one, 400, 2.6), 2.6);
});

test("a smaller screen zooms out, never past the limit in", () => {
  const view = viewAround(region("Europe"))!;
  assert.ok(zoomFor(view, 350, 9) < zoomFor(view, 700, 9));
  assert.equal(zoomFor(view, 5000, 2.5), 2.5);
});
