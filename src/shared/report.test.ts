import assert from "node:assert/strict";
import { test } from "node:test";
import { buildReport, hardestIds, type RoundEntry } from "./report.ts";

const C = ["FRA", "BRA", "MNG", "TCD"].map((id) => ({ id, name: id }));
const hit = { score: 5000, km: 0 };

test("hardest first, with averages over pins and over the whole class", () => {
  const r = buildReport(C.slice(0, 3), [
    [hit, { score: 1000, km: 3000 }, null],
    [hit, { score: 3000, km: 1000 }, { score: 4000, km: 500 }],
  ]);
  assert.deepEqual(r.map((x) => x.countryId), ["BRA", "MNG", "FRA"]); // MNG and BRA tie on points; BRA's pins were further off
  assert.deepEqual(r[0], { round: 2, countryId: "BRA", country: "BRA", status: "played", players: 2, correct: 0, noAnswer: 0, avgKm: 2000, avgScore: 2000 });
  assert.deepEqual([r[1].avgKm, r[1].avgScore, r[1].noAnswer], [500, 2000, 1]);
  assert.equal(r[2].correct, 2);
  assert.deepEqual(hardestIds(r), ["BRA", "MNG"]); // everybody got FRA
});

test("skipped, unplayed and unanswered rounds are told apart", () => {
  const row: RoundEntry[] = [hit, { none: "skipped" }, { none: "nobody" }, { none: "notPlayed" }];
  const r = buildReport(C, [row, [null, ...row.slice(1)]]);
  assert.deepEqual(r.map((x) => [x.countryId, x.status, x.noAnswer]), [
    ["MNG", "played", 2], ["FRA", "played", 1], ["BRA", "skipped", 0], ["TCD", "notPlayed", 0],
  ]);
  assert.deepEqual(hardestIds(r), ["MNG", "FRA"]);
});

test("games saved before those reasons existed (only null)", () => {
  const r = buildReport(C, [[hit, null, { score: 10, km: 9000 }, null], [null, null, null, null]]);
  assert.deepEqual(r.map((x) => [x.countryId, x.status]), [["BRA", "played"], ["MNG", "played"], ["FRA", "played"], ["TCD", "notPlayed"]]);
});

test("no players, and rows shorter than the game", () => {
  assert.ok(buildReport(C, []).every((x) => x.status === "notPlayed" && x.avgScore === 0));
  assert.deepEqual(hardestIds(buildReport(C, [])), []);
  assert.equal(buildReport(C, [[hit]]).length, 4);
});

test("hardestIds keeps the harder half of a long game", () => {
  const many = Array.from({ length: 10 }, (_, i) => ({ id: `C${i}`, name: `C${i}` }));
  const r = buildReport(many, [many.map((_, i) => ({ score: i * 100, km: 5000 - i }))]);
  assert.deepEqual(hardestIds(r), ["C0", "C1", "C2", "C3", "C4"]);
});
