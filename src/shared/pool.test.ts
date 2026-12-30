import assert from "node:assert/strict";
import { test } from "node:test";
import { collapseStates } from "./pool.ts";

test("a mixed draw keeps exactly one US state and every country", () => {
  const ids = ["FRA", "US-TX", "US-OH", "BRA", "US-ME"];
  assert.deepEqual(collapseStates(ids, () => 0), ["FRA", "US-TX", "BRA"]);
  assert.deepEqual(collapseStates(ids, () => 0.99), ["FRA", "BRA", "US-ME"]);
  assert.deepEqual(collapseStates(["FRA"], () => 0), ["FRA"]);
});
