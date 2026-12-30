import assert from "node:assert/strict";
import { test } from "node:test";
import { countMatches, countPool, filterPool, type PoolCountry, type PoolFilter } from "./filter.ts";

const pool: PoolCountry[] = [
  { id: "FRA", continent: "Europe", difficulty: 1 },
  { id: "AND", continent: "Europe", difficulty: 3 },
  { id: "BRA", continent: "South America", difficulty: 1 },
];

test("no filter means every country", () => {
  assert.equal(filterPool(pool, { continent: null, difficulty: null }, () => 0).length, 3);
});

test("filters combine, and the counts agree with the filter", () => {
  const cases: [PoolFilter, string[]][] = [
    [{ continent: "Europe", difficulty: null }, ["FRA", "AND"]],
    [{ continent: null, difficulty: 1 }, ["FRA", "BRA"]],
    [{ continent: "Europe", difficulty: 3 }, ["AND"]],
    [{ continent: "South America", difficulty: 3 }, []],
  ];
  for (const [f, ids] of cases) {
    assert.deepEqual(filterPool(pool, f, () => 0), ids);
    assert.equal(countMatches(countPool(pool), f), ids.length);
  }
});

test("US states share one place in a whole-world game, but not in a game about the US", () => {
  const us = (id: string, difficulty: 1 | 2 | 3) => ({ id, continent: "United States", difficulty });
  const mixed = [...pool, us("US-TX", 1), us("US-CA", 1), us("US-DE", 3)];
  const cases: [PoolFilter, string[]][] = [
    [{ continent: null, difficulty: null }, ["FRA", "AND", "BRA", "US-TX"]],
    [{ continent: null, difficulty: 1 }, ["FRA", "BRA", "US-TX"]],
    [{ continent: null, difficulty: 2 }, []],
    [{ continent: null, difficulty: 3 }, ["AND", "US-DE"]], // difficulty first, then one of the states left
    [{ continent: "United States", difficulty: null }, ["US-TX", "US-CA", "US-DE"]],
    [{ continent: "United States", difficulty: 1 }, ["US-TX", "US-CA"]],
  ];
  for (const [f, ids] of cases) {
    assert.deepEqual(filterPool(mixed, f, () => 0), ids);
    assert.equal(countMatches(countPool(mixed), f), ids.length);
  }
});
