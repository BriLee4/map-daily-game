import assert from "node:assert/strict";
import { test } from "node:test";
import { MISS_KM, parseMisses, roundOptions, shuffled, updateMisses, withHint } from "./practice.ts";

test("a far guess adds a country to the review list, once", () => {
  assert.deepEqual(updateMisses([], "TCD", 900), ["TCD"]);
  assert.deepEqual(updateMisses(["TCD", "LAO"], "TCD", 900), ["LAO", "TCD"]);
});

test("only an unaided right answer removes a country", () => {
  assert.deepEqual(updateMisses(["TCD", "LAO"], "TCD", 0), ["LAO"]);
  assert.deepEqual(updateMisses(["TCD"], "TCD", 0, true), ["TCD"]);
  assert.deepEqual(updateMisses(["TCD"], "TCD", 120), ["TCD"]);
});

test("a near guess is not a miss", () => {
  assert.deepEqual(updateMisses([], "TCD", MISS_KM), []);
  assert.deepEqual(updateMisses([], "TCD", 0), []);
});

test("damaged review lists are cleaned", () => {
  for (const bad of [null, "TCD", 3, { TCD: 1 }]) assert.deepEqual(parseMisses(bad), []);
  assert.deepEqual(parseMisses(["TCD", 4, null, "TCD", "chad", "LAO"]), ["TCD", "LAO"]);
  assert.deepEqual(parseMisses(["USA", "US-TX", "US-"]), ["US-TX"]);
});

test("a hint costs a quarter", () => {
  assert.equal(withHint(5000), 3750);
  assert.equal(withHint(0), 0);
});

test("round choices never promise more countries than there are", () => {
  assert.deepEqual(roundOptions(54, [5, 10, 20]), [5, 10, 20]);
  assert.deepEqual(roundOptions(12, [5, 10, 20]), [5, 10, 12]);
  assert.deepEqual(roundOptions(10, [5, 10, 20]), [5, 10]);
  assert.deepEqual(roundOptions(4, [5, 10, 20]), [4]);
});

test("shuffling keeps every country and leaves the input alone", () => {
  const ids = ["A", "B", "C", "D"];
  assert.deepEqual(shuffled(ids).sort(), ids);
  assert.deepEqual(ids, ["A", "B", "C", "D"]);
});
