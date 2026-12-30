// Builds src/shared/facts.json (capital, flag code, land neighbours, difficulty) for every country in
// countries.json. Source: Natural Earth (public domain).
// Download first:
//   B=https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson
//   curl -L -o data/ne_50m_admin_0_countries.geojson $B/ne_50m_admin_0_countries.geojson
//   curl -L -o data/ne_10m_populated_places_simple.geojson $B/ne_10m_populated_places_simple.geojson
// Run: npm run data:facts
import { readFileSync, writeFileSync } from "node:fs";

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const admin = new Map(read("../data/ne_50m_admin_0_countries.geojson").features.map((f) => [f.properties.ADM0_A3, f]));
const places = read("../data/ne_10m_populated_places_simple.geojson").features.map((f) => f.properties);
const countries = read("../src/shared/countries.json").features;

// Natural Earth lists several "capitals" for some countries, or uses an outdated/other-language name.
const CAPITAL = {
  SWZ: "Mbabane", NLD: "Amsterdam", LKA: "Sri Jayawardenepura Kotte", PHL: "Manila", TZA: "Dodoma",
  MAR: "Rabat", MYS: "Kuala Lumpur", JPN: "Tokyo", BEN: "Porto-Novo", NGA: "Abuja", CHL: "Santiago",
  CIV: "Yamoussoukro", BOL: "Sucre", MMR: "Naypyidaw", ZAF: "Pretoria", NRU: "Yaren", SDS: "Juba",
  KAZ: "Astana", BDI: "Gitega", USA: "Washington, D.C.", UKR: "Kyiv", GNQ: "Malabo",
  DNK: "Copenhagen", COL: "Bogotá", AND: "Andorra la Vella", PLW: "Ngerulmud", KIR: "South Tarawa",
  // Disputed: shown without a capital.
  ISR: null, PSX: null, SAH: null,
};
// Real land borders too short, or not drawn, at this map scale (Kazungula; Ceuta and Melilla).
const EXTRA_BORDERS = [["BWA", "ZMB"], ["ESP", "MAR"]];
const ISO2 = { KOS: "XK" };

// 1 = most classes know it, 3 = small or rarely taught. Starts from Natural Earth's label rank.
const EASY = new Set(["ISL", "IRL", "NOR", "SWE", "FIN", "POL", "GRC", "UKR", "CUB", "CHE", "NLD", "MDG", "MNG", "PAK", "THA", "PHL", "SAU"]);
const NOT_EASY = new Set(["COD", "PNG", "BEL", "ETH"]);

const capitals = new Map();
for (const p of places) if (p.featurecla === "Admin-0 capital" && !capitals.has(p.adm0_a3)) capitals.set(p.adm0_a3, p.name);

// Countries that share at least two border vertices are neighbours.
const vertices = new Map();
for (const f of countries) {
  const g = admin.get(f.properties.id).geometry;
  for (const poly of g.type === "Polygon" ? [g.coordinates] : g.coordinates)
    for (const ring of poly) for (const c of ring) {
      const k = c.map((n) => n.toFixed(4)).join();
      if (!vertices.has(k)) vertices.set(k, new Set());
      vertices.get(k).add(f.properties.id);
    }
}
const shared = new Map();
for (const ids of vertices.values())
  for (const a of ids) for (const b of ids) if (a !== b) shared.set(`${a},${b}`, (shared.get(`${a},${b}`) ?? 0) + 1);
for (const [a, b] of EXTRA_BORDERS) for (const k of [`${a},${b}`, `${b},${a}`]) shared.set(k, 2);

const out = {};
for (const { properties: { id } } of countries) {
  const p = admin.get(id).properties;
  const iso = ISO2[id] ?? p.ISO_A2_EH;
  const difficulty = EASY.has(id) || (p.LABELRANK <= 2 && !NOT_EASY.has(id)) ? 1 : p.LABELRANK <= 4 ? 2 : 3;
  out[id] = {
    capital: id in CAPITAL ? CAPITAL[id] : (capitals.get(id) ?? null),
    iso2: /^[A-Z]{2}$/.test(iso) ? iso : null,
    neighbours: countries.filter((c) => c.properties.pool).map((c) => c.properties.id).filter((o) => (shared.get(`${id},${o}`) ?? 0) >= 2),
    difficulty,
  };
}
writeFileSync(new URL("../src/shared/facts.json", import.meta.url), JSON.stringify(out));
console.log(`wrote facts for ${Object.keys(out).length} countries`);
