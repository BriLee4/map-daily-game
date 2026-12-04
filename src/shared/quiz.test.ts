import assert from "node:assert/strict";
import { test } from "node:test";
import { QUIZ_BASE, QUIZ_MAX, quizScore } from "./quiz.ts";

test("wrong answers score nothing, however fast", () => {
  assert.equal(quizScore(false, 0, 30_000), 0);
});

test("an instant correct answer scores the maximum", () => {
  assert.equal(quizScore(true, 0, 30_000), QUIZ_MAX);
});

test("the speed bonus falls linearly to the base score", () => {
  assert.equal(quizScore(true, 15_000, 30_000), 750);
  assert.equal(quizScore(true, 30_000, 30_000), QUIZ_BASE);
  assert.equal(quizScore(true, 45_000, 30_000), QUIZ_BASE); // late (network grace) still counts as correct
});
