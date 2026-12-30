// Builds src/shared/facts.json (capital, flag code, land neighbours, difficulty) for every country and US
// state in countries.json. Source: Natural Earth (public domain).
// Download first:
//   B=https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson
//   curl -L -o data/ne_50m_admin_0_countries.geojson $B/ne_50m_admin_0_countries.geojson
//   curl -L -o data/ne_10m_populated_places_simple.geojson $B/ne_10m_populated_places_simple.geojson
// Run: npm run data:facts
import { readFileSync, writeFileSync } from "node:fs";
import { isUsState, LEGACY_USA } from "../src/shared/pool.ts";

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const admin = new Map(read("../data/ne_50m_admin_0_countries.geojson").features.map((f) => [f.properties.ADM0_A3, f]));
const places = read("../data/ne_10m_populated_places_simple.geojson").features.map((f) => f.properties);
const countries = read("../src/shared/countries.json").features;

// Natural Earth lists several "capitals" for some countries, or uses an outdated/other-language name.
const CAPITAL = {
  SWZ: "Mbabane", NLD: "Amsterdam", LKA: "Sri Jayawardenepura Kotte", PHL: "Manila", TZA: "Dodoma",
  MAR: "Rabat", MYS: "Kuala Lumpur", JPN: "Tokyo", BEN: "Porto-Novo", NGA: "Abuja", CHL: "Santiago",
  CIV: "Yamoussoukro", BOL: "Sucre", MMR: "Naypyidaw", ZAF: "Pretoria", NRU: "Yaren", SDS: "Juba",
  KAZ: "Astana", BDI: "Gitega", UKR: "Kyiv", GNQ: "Malabo",
  DNK: "Copenhagen", COL: "Bogotá", AND: "Andorra la Vella", PLW: "Ngerulmud", KIR: "South Tarawa",
  // Disputed: shown without a capital.
  ISR: null, PSX: null, SAH: null,
};
// Real land borders too short, or not drawn, at this map scale (Kazungula; Ceuta and Melilla; the bits of
// Delaware on New Jersey's side of the river).
const EXTRA_BORDERS = [["BWA", "ZMB"], ["ESP", "MAR"], ["US-DE", "US-NJ"]];
const ISO2 = { KOS: "XK" };

// 1 = most classes know it, 3 = small or rarely taught. Starts from Natural Earth's label rank.
const EASY = new Set(["ISL", "IRL", "NOR", "SWE", "FIN", "POL", "GRC", "UKR", "CUB", "CHE", "NLD", "MDG", "MNG", "PAK", "THA", "PHL", "SAU"]);
const NOT_EASY = new Set(["COD", "PNG", "BEL", "ETH"]);

const capitals = new Map();
for (const p of places) if (p.featurecla === "Admin-0 capital" && !capitals.has(p.adm0_a3)) capitals.set(p.adm0_a3, p.name);

// US states: [capital, difficulty], both set by hand. 1 = big or easy to recognise, 3 = small or often mixed up.
const STATES = {
  AK: ["Juneau", 1], AL: ["Montgomery", 2], AR: ["Little Rock", 3], AZ: ["Phoenix", 1], CA: ["Sacramento", 1],
  CO: ["Denver", 1], CT: ["Hartford", 3], DE: ["Dover", 3], FL: ["Tallahassee", 1], GA: ["Atlanta", 2],
  HI: ["Honolulu", 1], IA: ["Des Moines", 3], ID: ["Boise", 2], IL: ["Springfield", 2], IN: ["Indianapolis", 3],
  KS: ["Topeka", 3], KY: ["Frankfort", 2], LA: ["Baton Rouge", 1], MA: ["Boston", 2], MD: ["Annapolis", 3],
  ME: ["Augusta", 1], MI: ["Lansing", 1], MN: ["Saint Paul", 2], MO: ["Jefferson City", 3], MS: ["Jackson", 3],
  MT: ["Helena", 1], NC: ["Raleigh", 2], ND: ["Bismarck", 2], NE: ["Lincoln", 3], NH: ["Concord", 3],
  NJ: ["Trenton", 2], NM: ["Santa Fe", 2], NV: ["Carson City", 1], NY: ["Albany", 1], OH: ["Columbus", 2],
  OK: ["Oklahoma City", 2], OR: ["Salem", 1], PA: ["Harrisburg", 2], RI: ["Providence", 3], SC: ["Columbia", 2],
  SD: ["Pierre", 2], TN: ["Nashville", 2], TX: ["Austin", 1], UT: ["Salt Lake City", 2], VA: ["Richmond", 2],
  VT: ["Montpelier", 3], WA: ["Olympia", 1], WI: ["Madison", 2], WV: ["Charleston", 3], WY: ["Cheyenne", 3],
};
// State lines that only meet out in a lake or at sea. Borders along a river do count.
const WATER_ONLY = [["US-MI", "US-MN"], ["US-MI", "US-IL"], ["US-NY", "US-RI"], ["US-OH", "CAN"], ["US-PA", "CAN"]];

// Places that share at least two border vertices are neighbours.
// Counted on the final shapes, where countries and states share the very same border points.
const vertices = new Map();
for (const { properties: { id }, geometry: g } of countries)
  for (const poly of g.type === "Polygon" ? [g.coordinates] : g.coordinates)
    for (const ring of poly) for (const c of ring) {
      const k = c.join();
      if (!vertices.has(k)) vertices.set(k, new Set());
      vertices.get(k).add(id);
    }
const shared = new Map();
for (const ids of vertices.values())
  for (const a of ids) for (const b of ids) if (a !== b) shared.set(`${a},${b}`, (shared.get(`${a},${b}`) ?? 0) + 1);
for (const [a, b] of EXTRA_BORDERS) for (const k of [`${a},${b}`, `${b},${a}`]) shared.set(k, 2);
for (const [a, b] of WATER_ONLY) for (const k of [`${a},${b}`, `${b},${a}`]) shared.delete(k);

const pool = countries.filter((c) => c.properties.pool).map((c) => c.properties.id);
function neighbours(id) {
  const ids = pool.filter((o) => (shared.get(`${id},${o}`) ?? 0) >= 2);
  // Canada and Mexico border "the United States", not a dozen states.
  if (isUsState(id) || !ids.some(isUsState)) return ids;
  return [...ids.filter((o) => !isUsState(o)), LEGACY_USA];
}

const out = {};
for (const { properties: { id } } of countries) {
  if (isUsState(id)) {
    const [capital, difficulty] = STATES[id.slice(3)] ?? [null, 3]; // the District of Columbia is only drawn
    out[id] = { capital, iso2: null, neighbours: neighbours(id), difficulty };
    continue;
  }
  const p = admin.get(id).properties;
  const iso = ISO2[id] ?? p.ISO_A2_EH;
  const difficulty = EASY.has(id) || (p.LABELRANK <= 2 && !NOT_EASY.has(id)) ? 1 : p.LABELRANK <= 4 ? 2 : 3;
  out[id] = {
    capital: id in CAPITAL ? CAPITAL[id] : (capitals.get(id) ?? null),
    iso2: /^[A-Z]{2}$/.test(iso) ? iso : null,
    neighbours: neighbours(id),
    difficulty,
  };
}
writeFileSync(new URL("../src/shared/facts.json", import.meta.url), JSON.stringify(out));
console.log(`wrote facts for ${Object.keys(out).length} countries and states`);
