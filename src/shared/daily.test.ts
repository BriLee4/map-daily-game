import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  bestStreak, brokenStreak, countdown, currentStreak, dailyPlaces, dailySchedule, puzzleNumber, puzzleStart, REST, shareText, STATE_REST,
  type DailyPlace, type DailyRecord,
} from "./daily.ts";
import type { CountryFacts, Difficulty } from "./facts.ts";
import { isUsState, LEGACY_USA, US_REGION } from "./pool.ts";

const read = (f: string) => JSON.parse(readFileSync(new URL(f, import.meta.url), "utf8"));
const facts = read("./facts.json") as Record<string, CountryFacts>;
const features = read("./countries.json").features as { properties: { id: string; continent: string; pool: boolean } }[];
const pool: DailyPlace[] = features
  .filter((f) => f.properties.pool)
  .map(({ properties: { id, continent } }) => ({ id, continent, difficulty: facts[id].difficulty }));

const DAYS = 1500;
const puzzles = dailySchedule(DAYS, pool);

/** Made-up countries on six continents plus 50 US states, so these tests hold whatever the real data does. */
const CONTINENTS = ["Africa", "Asia", "Europe", "North America", "Oceania", "South America"];
const madeUp: DailyPlace[] = [
  { id: LEGACY_USA, continent: "North America", difficulty: 1 },
  ...Array.from({ length: 240 }, (_, i) => ({ id: `C${i}`, continent: CONTINENTS[i % 6], difficulty: ((Math.floor(i / 6) % 3) + 1) as Difficulty })),
  ...Array.from({ length: 50 }, (_, i) => ({ id: `US-${i}`, continent: US_REGION, difficulty: ((i % 3) + 1) as Difficulty })),
];
const madeUpPuzzles = dailySchedule(DAYS, madeUp);
const played = (...ns: number[]): DailyRecord[] => ns.map((n) => ({ n, scores: [5000, 4000, 2000, 100, 5000] }));

/** Run with the process in another time zone. */
function inZone(tz: string, fn: () => void) {
  const before = process.env.TZ;
  process.env.TZ = tz;
  try { fn(); } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
}

test("puzzle #1 is 2026-12-30, by local calendar date", () => {
  for (const tz of ["UTC", "Pacific/Kiritimati", "Pacific/Pago_Pago"])
    inZone(tz, () => {
      assert.equal(puzzleNumber(new Date(2026, 11, 30, 0, 0, 0)), 1);
      assert.equal(puzzleNumber(new Date(2026, 11, 30, 23, 59, 59)), 1);
      assert.equal(puzzleNumber(new Date(2026, 11, 31)), 2);
      assert.equal(puzzleNumber(new Date(2027, 11, 30)), 366);
    });
});

test("every day is one puzzle on, through clock changes and leap years", () => {
  // Santiago and Beirut change their clocks at midnight, so some days don't start at 00:00
  for (const tz of ["America/New_York", "Europe/London", "Australia/Lord_Howe", "America/Santiago", "Asia/Beirut"])
    inZone(tz, () => {
      for (let n = 1; n < 900; n++) {
        const start = puzzleStart(n);
        assert.equal(puzzleNumber(start), n);
        assert.equal(puzzleNumber(new Date(start.getTime() - 1)), Math.max(1, n - 1));
        assert.equal(puzzleNumber(new Date(2026, 11, 29 + n, 23, 59)), n);
      }
    });
});

test("a wrong clock never crashes", () => {
  for (const d of [new Date(1970, 0, 1), new Date(2026, 11, 29), new Date(NaN)]) assert.equal(puzzleNumber(d), 1);
  const far = puzzleNumber(new Date(9999, 0, 1));
  assert.equal(dailyPlaces(far, pool).length, 5);
});

for (const [name, from, days] of [["real data", pool, puzzles], ["with US states", madeUp, madeUpPuzzles]] as const) {
  const by = new Map(from.map((p) => [p.id, p]));

  test(`${name}: five places from the pool, easy to hard, never the whole USA`, () => {
    for (const ids of days) {
      assert.equal(new Set(ids).size, 5);
      assert.deepEqual(ids.map((id) => by.get(id)?.difficulty), [1, 1, 2, 2, 3]);
      assert.ok(!ids.includes(LEGACY_USA));
    }
  });

  test(`${name}: at least four continents a day`, () => {
    for (const ids of days) {
      const areas = ids.map((id) => (isUsState(id) ? "North America" : by.get(id)!.continent));
      assert.ok(new Set(areas).size >= 4, ids.join());
    }
  });

  test(`${name}: places rest before they come back, and every country gets a turn`, () => {
    const last = new Map<string, number>();
    days.forEach((ids, day) => ids.forEach((id) => {
      if (last.has(id)) assert.ok(day - last.get(id)! > REST[by.get(id)!.difficulty], `${id} back after ${day - last.get(id)!} days`);
      last.set(id, day);
    }));
    for (const { id } of from) assert.ok(last.has(id) || isUsState(id) || id === LEGACY_USA, `${id} never came up`);
  });
}

test("US states: one at most, well spaced, about as often as a single country", () => {
  const stateDays = madeUpPuzzles.flatMap((ids, day) => ids.filter(isUsState).map(() => day));
  stateDays.forEach((day, i) => { if (i) assert.ok(day - stateDays[i - 1] > STATE_REST); });
  const perYear = (stateDays.length / DAYS) * 365;
  assert.ok(perYear >= 4 && perYear <= 12, `${perYear} a year`);
});

test("the same for everyone: fixed output, whatever order the pool is in", () => {
  assert.deepEqual(dailyPlaces(37, [...pool].reverse()), puzzles[36]);
  // Made-up pool on purpose. If this fails, the draw itself changed: live players would get different puzzles.
  assert.deepEqual([1, 2, 3].map((n) => dailyPlaces(n, [...madeUp].reverse())), [["C148", "C146", "C187", "C82", "C141"], ["C217", "C0", "C150", "C100", "C14"], ["C162", "C57", "C25", "C6", "C197"]]);
});

test("streaks", () => {
  assert.equal(currentStreak([], 5), 0);
  assert.equal(currentStreak(played(3, 4, 5), 5), 3);
  assert.equal(currentStreak(played(3, 4), 5), 2); // today not played yet
  assert.equal(currentStreak(played(2, 3), 5), 0); // missed #4
  assert.equal(currentStreak(played(2, 3, 5), 5), 1);
  assert.equal(currentStreak(played(5, 4, 99), 5), 2); // order and stray future results don't matter
  assert.equal(bestStreak(played(1, 2, 3, 5, 6)), 3);
  assert.equal(bestStreak([]), 0);
  assert.equal(brokenStreak(played(2, 3), 5), 2);
  assert.equal(brokenStreak(played(3, 4), 5), 0);
  assert.equal(brokenStreak([], 5), 0);
});

test("share text", () => {
  assert.equal(
    shareText(played(12)[0], 4, "https://geomapquiz.com/daily"),
    "Geo Map Quiz Daily #12\n🟩🟨🟧🟥🟩 16,100/25,000\n🔥 4-day streak\nhttps://geomapquiz.com/daily",
  );
  assert.ok(!shareText(played(1)[0], 1, "x").includes("streak"));
});

test("countdown", () => {
  assert.equal(countdown(5 * 3600_000 + 3 * 60_000 + 9000), "5:03:09");
  assert.equal(countdown(-5), "0:00:00");
});
