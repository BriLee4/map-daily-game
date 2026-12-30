import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { bbox, haversineKm, pointInCountry, type Position } from "./geo.ts";
import { unpackCountries } from "./pack.ts";
import { isUsState, US_REGION } from "./pool.ts";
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

const facts = read("./facts.json");
const byId = new Map<string, any>(countries.features.map((f: any) => [f.properties.id, f]));
const states = [...byId.values()].filter((f) => isUsState(f.properties.id) && f.properties.pool);

test("the United States is 50 states, plus a District of Columbia that is only drawn", () => {
  assert.equal(states.length, 50);
  assert.ok(!byId.has("USA"));
  assert.equal(byId.get("US-DC").properties.pool, false);
  assert.ok(states.every((f) => f.properties.continent === US_REGION));
  const names = [...byId.values()].map((f) => f.properties.name);
  assert.equal(new Set(names).size, names.length);
  assert.equal(byId.get("GEO").properties.name, "Georgia (country)");
  assert.equal(byId.get("US-GA").properties.name, "Georgia (US state)");
});

test("each state's label point is inside it (Hawaii's sits on Oahu)", () => {
  for (const f of states) assert.ok(pointInCountry([f.properties.lx, f.properties.ly], f.geometry), f.properties.name);
  assert.ok(pointInCountry([173.1, 52.9], byId.get("US-AK").geometry), "Attu, across the date line");
  assert.ok(bbox(byId.get("US-HI").geometry)[0] > -170, "Midway is not in Hawaii");
});

test("the states leave no gap or overlap between them, Canada and Mexico", () => {
  // Every spot in a grid from southern Canada to northern Mexico is in at most one place, and the
  // interior is always in exactly one.
  const places = [...states, byId.get("US-DC"), byId.get("CAN"), byId.get("MEX")];
  for (let lng = -122.98; lng < -82; lng += 0.43)
    for (let lat = 26.03; lat < 52; lat += 0.37) {
      const inside = places.filter((f) => pointInCountry([lng, lat], f.geometry)).map((f) => f.properties.id);
      assert.ok(inside.length <= 1, `${lng},${lat} is in ${inside}`);
      if (lat > 33 && lng > -117) assert.equal(inside.length, 1, `${lng},${lat} is nowhere`);
    }
});

test("state facts: a capital each, no flag, borders that go both ways", () => {
  for (const { properties: { id } } of states) {
    const f = facts[id];
    assert.ok(f.capital && f.iso2 === null && [1, 2, 3].includes(f.difficulty), id);
    for (const n of f.neighbours) assert.ok(isUsState(n) ? facts[n].neighbours.includes(id) : ["CAN", "MEX"].includes(n), `${id} ${n}`);
  }
  assert.deepEqual(facts["US-AZ"].neighbours.includes("US-CO"), false); // four corners
  assert.deepEqual(facts["US-HI"].neighbours, []);
  assert.deepEqual(facts.CAN.neighbours, ["USA"]);
  assert.ok(facts.MEX.neighbours.includes("USA") && !facts.MEX.neighbours.some(isUsState));
});
