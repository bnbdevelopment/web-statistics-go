import { test } from "node:test";
import assert from "node:assert/strict";
import { startTrafficTimer } from "../public/traffic-timer.mjs";

function setup(t, visibilityState = "visible") {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1_000_000 });
  globalThis.window = new EventTarget();
  globalThis.document = Object.assign(new EventTarget(), { visibilityState });
  const calls = [];
  const stop = startTrafficTimer((...args) => calls.push(args));
  t.after(() => {
    stop();
    delete globalThis.window;
    delete globalThis.document;
  });
  return {
    calls, stop,
    tick: ms => t.mock.timers.tick(ms),
    input: type => window.dispatchEvent(new Event(type)),
    visible: value => {
      document.visibilityState = value ? "visible" : "hidden";
      document.dispatchEvent(new Event("visibilitychange"));
    },
  };
}

test("idle tabs skip the five-minute request and resume once on the next input", t => {
  const { calls, tick, input } = setup(t);
  tick(180_000);
  input("keydown");
  tick(120_000);
  assert.deepEqual(calls, [[]]);
  tick(300_000);
  input("scroll");
  input("pointerdown");
  assert.deepEqual(calls, [[], []]);
  tick(300_000);
  assert.equal(calls.length, 2);
});

test("periodic requests only run with recent activity and carry no input data", t => {
  const { calls, tick, input, stop } = setup(t);
  tick(220_000);
  input("touchstart");
  tick(79_999);
  assert.equal(calls.length, 1);
  tick(1);
  assert.deepEqual(calls, [[], []]);
  stop();
  tick(350_000);
  input("keydown");
  assert.equal(calls.length, 2);
});

test("a hidden load waits for visibility, and returning early never duplicates a request", t => {
  const { calls, tick, visible, input } = setup(t, "hidden");
  tick(500_000);
  input("scroll");
  assert.equal(calls.length, 0);
  visible(true);
  tick(20_000);
  visible(false);
  visible(true);
  assert.equal(calls.length, 1);
  visible(false);
  tick(300_000);
  input("pointerdown");
  assert.equal(calls.length, 1);
  visible(true);
  input("pageshow");
  assert.deepEqual(calls, [[], []]);
});
