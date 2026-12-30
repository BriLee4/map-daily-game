// Builds src/shared/countries.json from Natural Earth 1:50m countries and US states (public domain).
// The United States is quizzed as its 50 states (see src/shared/pool.ts), so it has no feature of its own.
// Source: https://github.com/nvkelso/natural-earth-vector
// Download first:
//   B=https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson
//   curl -L -o data/ne_50m_admin_0_countries.geojson $B/ne_50m_admin_0_countries.geojson
//   curl -L -o data/ne_50m_admin_1_states_provinces.geojson $B/ne_50m_admin_1_states_provinces.geojson
// Run: npm run data
import { readFileSync, writeFileSync } from "node:fs";

const read = (name) => JSON.parse(readFileSync(new URL(`../data/${name}.geojson`, import.meta.url), "utf8")).features;
const countries = read("ne_50m_admin_0_countries");
const states = read("ne_50m_admin_1_states_provinces").filter((f) => f.properties.adm0_a3 === "USA");

// Not offered in the random pool (still pickable for custom rounds and drawn on the globe).
const NOT_IN_RANDOM_POOL = new Set([
  "Jersey", "Guernsey", "Isle of Man", "Åland", "Aruba", "Curaçao", "Sint Maarten",
  "Macao", "Hong Kong", "N. Cyprus", "Somaliland", "Greenland",
]);
const POOL_TYPES = new Set(["Sovereign country", "Country", "Sovereignty"]);
const EXTRA_POOL = new Set(["Israel", "Kosovo", "Palestine"]);
// Friendlier display names than Natural Earth's abbreviations.
const RENAME = {
  "Georgia": "Georgia (country)", // the state is "Georgia (US state)"
  "eSwatini": "Eswatini",
  "Dem. Rep. Congo": "Democratic Republic of the Congo",
  "Congo": "Republic of the Congo",
  "Central African Rep.": "Central African Republic",
  "Dominican Rep.": "Dominican Republic",
  "Bosnia and Herz.": "Bosnia and Herzegovina",
  "Eq. Guinea": "Equatorial Guinea",
  "S. Sudan": "South Sudan",
  "Solomon Is.": "Solomon Islands",
  "Marshall Is.": "Marshall Islands",
  "Antigua and Barb.": "Antigua and Barbuda",
  "St. Vin. and Gren.": "Saint Vincent and the Grenadines",
  "St. Kitts and Nevis": "Saint Kitts and Nevis",
  "United States of America": "United States",
  "W. Sahara": "Western Sahara",
  "Faeroe Is.": "Faroe Islands",
  "Falkland Is.": "Falkland Islands",
  "Cayman Is.": "Cayman Islands",
  "Cook Is.": "Cook Islands",
  "N. Mariana Is.": "Northern Mariana Islands",
  "U.S. Virgin Is.": "U.S. Virgin Islands",
  "British Virgin Is.": "British Virgin Islands",
  "Turks and Caicos Is.": "Turks and Caicos Islands",
  "Fr. Polynesia": "French Polynesia",
  "N. Cyprus": "Northern Cyprus",
  "São Tomé and Principe": "São Tomé and Príncipe",
};
const SKIP = new Set(["Antarctica", "Ashmore and Cartier Is.", "Siachen Glacier", "Indian Ocean Ter.",
  "Br. Indian Ocean Ter.", "Heard I. and McDonald Is.", "Fr. S. Antarctic Lands", "S. Geo. and the Is."]);

const r = (n) => Math.round(n * 100) / 100;
function ring(coords) {
  const out = [];
  for (const [x, y] of coords) {
    const p = [r(x), r(y)];
    const last = out[out.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) out.push(p);
  }
  if (out.length < 4) return null; // collapsed by rounding
  const a = out[0], b = out[out.length - 1];
  if (a[0] !== b[0] || a[1] !== b[1]) out.push([a[0], a[1]]);
  return out;
}
function polygon(rings) {
  const outer = ring(rings[0]);
  if (!outer) return null;
  return [outer, ...rings.slice(1).map(ring).filter(Boolean)];
}
function geometry(g) {
  const polys = (g.type === "Polygon" ? [g.coordinates] : g.coordinates).map(polygon).filter(Boolean);
  // Tiny countries (e.g. Vatican) can collapse entirely at 2 decimals; keep the original first ring then.
  if (polys.length === 0) {
    const first = g.type === "Polygon" ? g.coordinates : g.coordinates[0];
    return { type: "Polygon", coordinates: [first[0].map(([x, y]) => [Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4])] };
  }
  return polys.length === 1 ? { type: "Polygon", coordinates: polys[0] } : { type: "MultiPolygon", coordinates: polys };
}

const features = [];
for (const f of countries) {
  const p = f.properties;
  if (SKIP.has(p.NAME) || p.ADM0_A3 === "USA") continue;
  const pool = (POOL_TYPES.has(p.TYPE) || EXTRA_POOL.has(p.NAME)) && !NOT_IN_RANDOM_POOL.has(p.NAME);
  let continent = p.CONTINENT;
  if (continent.startsWith("Seven seas")) continent = p.REGION_UN === "Africa" ? "Africa" : "Asia";
  features.push({
    type: "Feature",
    properties: {
      id: p.ADM0_A3,
      name: RENAME[p.NAME] ?? p.NAME,
      continent,
      pool,
      lx: r(p.LABEL_X),
      ly: r(p.LABEL_Y),
    },
    geometry: geometry(f.geometry),
  });
}

// ---- US states. The two source files agree on nearly every border point once rounded; the rest is fixed
// here so that the states together fill exactly the shape the country had, with no gap at Canada or Mexico.
const key = ([x, y]) => `${r(x)},${r(y)}`;
const polygonsOf = (f) => (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates);
const pointsOf = (polygons) => new Set(polygons.flat(2).map(key));
const usa = polygonsOf(countries.find((f) => f.properties.ADM0_A3 === "USA"));
const usaPoints = pointsOf(usa);
const stateSets = states.map((f) => pointsOf(polygonsOf(f)));
const statePoints = pointsOf(states.flatMap(polygonsOf));
/** points on a line between two states */
const inland = new Set([...statePoints].filter((k) => stateSets.filter((s) => s.has(k)).length > 1));

// Where a state line meets Canada partway along a border segment, move that end to the nearest corner of
// the border. (Other such meetings already lie exactly on the segment.)
const SNAP = {
  "-139.06,60": [-139.04, 59.99], // Alaska
  "-69.05,47.29": [-69.05, 47.27], // Maine
  "-71.08,45.29": [-71.06, 45.31], // Maine and New Hampshire
  "-83.12,41.95": [-83.14, 41.98], // Michigan and Ohio, in Lake Erie
};
for (const [from, to] of Object.entries(SNAP))
  if (!statePoints.has(from) || !usaPoints.has(key(to))) throw new Error("source data changed, check SNAP " + from);

for (const f of states) {
  const p = f.properties;
  const id = p.iso_3166_2;
  // Leave out bits the country map does not give to the US: Midway (not part of Hawaii) and Point
  // Roberts (Canada's shape covers it). Add the far Aleutians, which only the country map has.
  const polygons = polygonsOf(f).filter((poly) => poly[0].some((c) => usaPoints.has(key(c)) || inland.has(key(c))));
  if (id === "US-AK") polygons.push(...usa.filter((poly) => !poly[0].some((c) => statePoints.has(key(c)))));
  features.push({
    type: "Feature",
    properties: {
      id,
      name: ["Georgia", "Washington"].includes(p.name) ? `${p.name} (US state)` : p.name,
      continent: "United States",
      pool: id !== "US-DC",
      lx: r(p.longitude),
      ly: r(p.latitude),
    },
    geometry: geometry({
      type: "MultiPolygon",
      coordinates: polygons.map((poly) => poly.map((points) => points.map((c) => SNAP[key(c)] ?? c))),
    }),
  });
}
features.sort((a, b) => a.properties.name.localeCompare(b.properties.name));
for (const field of ["id", "name"]) {
  const used = new Set();
  for (const { properties: p } of features) {
    if (used.has(p[field])) throw new Error(`duplicate ${field} ${p[field]}`);
    used.add(p[field]);
  }
}
writeFileSync(
  new URL("../src/shared/countries.json", import.meta.url),
  JSON.stringify({ type: "FeatureCollection", features }),
);
console.log(`wrote ${features.length} countries and states (${features.filter((f) => f.properties.pool).length} in random pool)`);
