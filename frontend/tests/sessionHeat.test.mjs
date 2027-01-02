import { test } from "node:test";
import assert from "node:assert/strict";
import { sessionHeat } from "../utils/sessionHeat.ts";

test("the same sessions produce the same heat regardless of settlement count", () => {
  const point = { x: 8, y: 8, sessions: 100 };
  const whole = sessionHeat([point], 16, 16, 5);
  const split = sessionHeat(Array(10).fill({ ...point, sessions: 10 }), 16, 16, 5);
  assert.ok(split.weights.every((value, i) => Math.abs(value - whole.weights[i]) < 1e-10));
  assert.equal(split.peak, whole.peak);
  assert.equal(whole.peak, 100);
});

test("one high-traffic city outweighs many nearby one-session towns", () => {
  const towns = Array.from({ length: 10 }, (_, x) => ({ x, y: 5, sessions: 1 }));
  const { weights, peak } = sessionHeat([...towns, { x: 20, y: 5, sessions: 100 }], 30, 10, 5);
  assert.equal(peak, 100);
  assert.equal(weights[170], 100);
  assert.ok(weights[155] > 1 && weights[155] <= 10);
  assert.equal(weights[165], 0);
});

test("off-screen points are clipped and empty maps have zero heat", () => {
  const { weights, peak } = sessionHeat([{ x: -1, y: 1, sessions: 5 }], 10, 3, 3);
  assert.ok(peak > 0 && peak < 5);
  assert.equal(weights[9], 0);
  assert.equal(sessionHeat([], 5, 5, 2).peak, 0);
});
