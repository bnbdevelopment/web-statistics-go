import { test } from "node:test";
import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import * as dates from "../utils/date.ts";

test("one selected day compares with the preceding calendar day across a year boundary", () => {
  const day = new Date(2026, 0, 1);
  const periods = dates.comparisonPeriods(day, day);
  assert.deepEqual(periods.current, { from: "2026-01-01", to: "2026-01-01" });
  assert.deepEqual(periods.previous, { from: "2025-12-31", to: "2025-12-31" });
});

test("inclusive date ranges keep equal day counts across both Budapest clock changes", () => {
  for (const [month, day, previous] of [
    [2, 28, { from: "2026-03-25", to: "2026-03-27" }],
    [9, 24, { from: "2026-10-21", to: "2026-10-23" }],
  ]) {
    const periods = dates.comparisonPeriods(new Date(2026, month, day), new Date(2026, month, day + 2));
    assert.deepEqual(periods.previous, previous);
  }
});

test("rolling comparison uses adjacent 24-hour windows at the same instant even across DST", () => {
  const periods = dates.comparisonPeriods(null, null, new Date("2026-03-29T11:35:10.123Z"));
  assert.deepEqual(periods.current, { from: "2026-03-28T11:35:10.123Z", to: "2026-03-29T11:35:10.123Z" });
  assert.deepEqual(periods.previous, { from: "2026-03-27T11:35:10.123Z", to: "2026-03-28T11:35:10.123Z" });
  assert.equal(periods.intervals, 24);
});

test("chart aligns by bucket, keeps both timestamps and leaves missing data blank", async () => {
  const { alignTraffic } = await import("../utils/traffic.ts");
  const current = [
    { interval: 0, timestamp: "2026-03-29T00:00:00Z", uniqueSessions: 4, totalRequests: 7 },
    { interval: 1, timestamp: "2026-03-29T01:00:00Z", uniqueSessions: 2, totalRequests: 3 },
  ];
  const previous = [{ interval: 1, timestamp: "2026-03-28T01:00:00Z", uniqueSessions: 0, totalRequests: 0 }];
  const rows = alignTraffic(current, previous);
  assert.equal(rows[0].previousSessions, undefined);
  assert.equal(rows[1].previousSessions, 0);
  assert.equal(rows[1].previousRequests, 0);
  assert.equal(rows[1].totalRequests, 3);
  assert.equal(rows[1].timestamp, "2026-03-29T01:00:00Z");
  assert.equal(rows[1].previousTimestamp, "2026-03-28T01:00:00Z");
});

test("changing filters disposes a pending response even if fetch ignores cancellation", async (t) => {
  const { subscribe } = await import("../utils/request.ts");
  const late = Promise.withResolvers();
  t.mock.method(globalThis, "fetch", async (url) =>
    url === "/old" ? late.promise : Response.json({ traffic: 11 }));
  const results = [];
  const stop = subscribe("/old", result => results.push(result));
  stop();
  const cleanup = subscribe("/new", result => results.push(result));
  t.after(cleanup);
  await setImmediate();
  late.resolve(Response.json({ traffic: 42 }));
  await setImmediate();
  assert.deepEqual(results, [{ status: "ready", data: { traffic: 11 } }]);
});

test("failed active refresh clears the old count and polling can recover", async (t) => {
  const { subscribe } = await import("../utils/request.ts");
  t.mock.timers.enable({ apis: ["setInterval"] });
  const responses = [Response.json({ count: 6 }), new Response(null, { status: 503 }), Response.json({ count: 0 })];
  t.mock.method(globalThis, "fetch", async () => responses.shift());
  const results = [];
  t.after(subscribe("/active", result => results.push(result), "GET", 30000));
  await setImmediate();
  assert.deepEqual(results.at(-1), { status: "ready", data: { count: 6 } });
  t.mock.timers.tick(30000);
  await setImmediate();
  assert.deepEqual(results.at(-1), { status: "error" });
  t.mock.timers.tick(30000);
  await setImmediate();
  assert.deepEqual(results.at(-1), { status: "ready", data: { count: 0 } });
});

test("an overdue active request cannot keep an old count visible or overwrite the next refresh", async (t) => {
  const { subscribe } = await import("../utils/request.ts");
  t.mock.timers.enable({ apis: ["setInterval"] });
  const slow = Promise.withResolvers();
  const next = Promise.withResolvers();
  const responses = [Response.json({ count: 8 }), slow.promise, next.promise];
  t.mock.method(globalThis, "fetch", async () => responses.shift());
  const results = [];
  t.after(subscribe("/active", result => results.push(result), "GET", 30000));
  await setImmediate();
  t.mock.timers.tick(60000);
  assert.equal(results.at(-1).data, undefined);
  next.resolve(Response.json({ count: 12 }));
  await setImmediate();
  slow.resolve(Response.json({ count: 9 }));
  await setImmediate();
  assert.deepEqual(results.at(-1), { status: "ready", data: { count: 12 } });
});

test("chart dates use Budapest time and invalid timestamps do not break the dashboard", async () => {
  const { chartTime } = await import("../utils/traffic.ts");
  assert.match(chartTime("2026-03-29T01:15:00Z"), /\b0?3:15/);
  assert.match(chartTime("2026-10-25T01:15:00Z"), /\b0?2:15/);
  assert.equal(chartTime("missing"), "–");
});
