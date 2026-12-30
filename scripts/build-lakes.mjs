// Builds src/client/lib/lakes.json: the Great Lakes, drawn over the land so that Michigan and its
// neighbours look like themselves (Natural Earth's borders run through the middle of the lakes). Only a
// picture: scoring uses the borders, so a guess on a state's part of a lake is still in that state.
// Source: Natural Earth 1:50m lakes (public domain). Download first:
//   curl -L -o data/ne_50m_lakes.geojson https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_lakes.geojson
// Run: npm run data:lakes
import { readFileSync, writeFileSync } from "node:fs";

const NAMES = ["Lake Superior", "Lake Michigan", "Lake Huron", "Lake Erie", "Lake Ontario"];
const { features } = JSON.parse(readFileSync(new URL("../data/ne_50m_lakes.geojson", import.meta.url), "utf8"));
const round = (v) => (Array.isArray(v) ? v.map(round) : Math.round(v * 100) / 100);
const lakes = NAMES.map((name) => {
  const lake = features.find((f) => f.properties.name === name);
  if (!lake) throw new Error("not in the source file: " + name);
  return { type: "Feature", properties: { name }, geometry: { type: lake.geometry.type, coordinates: round(lake.geometry.coordinates) } };
});
const out = JSON.stringify({ type: "FeatureCollection", features: lakes });
writeFileSync(new URL("../src/client/lib/lakes.json", import.meta.url), out);
console.log(`wrote ${lakes.length} lakes, ${out.length} bytes`);
