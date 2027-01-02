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

test("alignTraffic preserves activeUsers and peakActiveAt while leaving missing values undefined", async () => {
  const { alignTraffic } = await import("../utils/traffic.ts");
  const current = [
    { interval: 0, timestamp: "2026-05-01T12:00:00Z", uniqueSessions: 4, totalRequests: 7, activeUsers: 3, peakActiveAt: "2026-05-01T12:18:00Z" },
    { interval: 1, timestamp: "2026-05-01T13:00:00Z", uniqueSessions: 1, totalRequests: 2 },
  ];
  const previous = [
    { interval: 0, timestamp: "2026-04-30T12:00:00Z", uniqueSessions: 2, totalRequests: 3, activeUsers: 2, peakActiveAt: "2026-04-30T12:10:00Z" },
  ];
  const rows = alignTraffic(current, previous);
  assert.equal(rows[0].activeUsers, 3);
  assert.equal(rows[0].peakActiveAt, "2026-05-01T12:18:00Z");
  assert.equal(rows[0].previousActiveUsers, 2);
  assert.equal(rows[0].previousPeakActiveAt, "2026-04-30T12:10:00Z");
  assert.equal(rows[1].activeUsers, undefined);
  assert.equal(rows[1].peakActiveAt, undefined);
  assert.equal(rows[1].previousActiveUsers, undefined);
  assert.equal(rows[1].previousPeakActiveAt, undefined);
});

test("peakActiveUsers selects maximum activeUsers keeping earliest tie and handles zero or missing data", async () => {
  const { peakActiveUsers } = await import("../utils/traffic.ts");
  assert.equal(peakActiveUsers([]), null);
  assert.equal(
    peakActiveUsers([{ interval: 0, timestamp: "2026-05-01T12:00:00Z", uniqueSessions: 1, totalRequests: 1 }]),
    null,
  );
  assert.deepEqual(
    peakActiveUsers([
      { interval: 0, timestamp: "2026-05-01T12:00:00Z", uniqueSessions: 0, totalRequests: 0, activeUsers: 0 },
      { interval: 1, timestamp: "2026-05-01T13:00:00Z", uniqueSessions: 0, totalRequests: 0, activeUsers: 0 },
    ]),
    { count: 0, interval: 0, at: undefined },
  );
  assert.deepEqual(
    peakActiveUsers([
      { interval: 0, timestamp: "2026-05-01T12:00:00Z", uniqueSessions: 1, totalRequests: 2, activeUsers: 2, peakActiveAt: "2026-05-01T12:05:00Z" },
      { interval: 1, timestamp: "2026-05-01T13:00:00Z", uniqueSessions: 3, totalRequests: 6, activeUsers: 4 },
      { interval: 2, timestamp: "2026-05-01T14:00:00Z", uniqueSessions: 4, totalRequests: 8, activeUsers: 4, peakActiveAt: "2026-05-01T14:12:00Z" },
      { interval: 3, timestamp: "2026-05-01T15:00:00Z", uniqueSessions: 2, totalRequests: 4, activeUsers: 3, peakActiveAt: "2026-05-01T15:03:00Z" },
    ]),
    { count: 4, interval: 1, at: "2026-05-01T13:00:00Z" },
  );
});

test("hasVisibleMetric ignores previous toggle when all metrics are unchecked", async () => {
  const { DEFAULT_TRAFFIC_SERIES, hasVisibleMetric } = await import("../utils/traffic.ts");
  assert.equal(hasVisibleMetric(DEFAULT_TRAFFIC_SERIES), true);
  assert.equal(
    hasVisibleMetric({ uniqueSessions: false, totalRequests: false, activeUsers: false, previous: true }),
    false,
  );
  assert.equal(
    hasVisibleMetric({ uniqueSessions: false, totalRequests: false, activeUsers: true, previous: false }),
    true,
  );
});

test("hasTrafficData recognizes carry-over activeUsers even when bucket requests are zero", async () => {
  const { hasTrafficData } = await import("../utils/traffic.ts");
  assert.equal(
    hasTrafficData([
      { interval: 0, timestamp: "2026-05-01T12:00:00Z", uniqueSessions: 0, totalRequests: 0, activeUsers: 0, previousRequests: 0, previousSessions: 0, previousActiveUsers: 0 },
    ]),
    false,
  );
  assert.equal(
    hasTrafficData([
      { interval: 0, timestamp: "2026-05-01T12:00:00Z", uniqueSessions: 0, totalRequests: 0, activeUsers: 1 },
    ]),
    true,
  );
  assert.equal(
    hasTrafficData([
      { interval: 0, timestamp: "2026-05-01T12:00:00Z", uniqueSessions: 0, totalRequests: 0, previousActiveUsers: 2 },
    ]),
    true,
  );
});

test("presetDates computes Budapest calendar ranges and parseIsoDateLocal validates dates", async () => {
  const { formatLocalDate, parseIsoDateLocal, presetDates } = await import("../utils/date.ts");
  const now = new Date("2026-05-10T22:30:00Z"); // 2026-05-11 00:30 in Europe/Budapest (CEST)
  assert.deepEqual(presetDates("24h", now), [null, null]);
  assert.deepEqual(presetDates("today", now).map(formatLocalDate), ["2026-05-11", "2026-05-11"]);
  assert.deepEqual(presetDates("yesterday", now).map(formatLocalDate), ["2026-05-10", "2026-05-10"]);
  assert.deepEqual(presetDates("7d", now).map(formatLocalDate), ["2026-05-05", "2026-05-11"]);
  assert.deepEqual(presetDates("30d", now).map(formatLocalDate), ["2026-04-12", "2026-05-11"]);
  assert.deepEqual(presetDates("90d", now).map(formatLocalDate), ["2026-02-11", "2026-05-11"]);
  assert.equal(formatLocalDate(parseIsoDateLocal("2026-05-11")), "2026-05-11");
  assert.equal(parseIsoDateLocal("2026-02-31"), null);
  assert.equal(parseIsoDateLocal("invalid"), null);
});

test("trafficToCsv formats Budapest timestamps and escapes cells cleanly", async () => {
  const { trafficToCsv } = await import("../utils/traffic.ts");
  const csv = trafficToCsv([
    {
      interval: 0,
      timestamp: "2026-05-01T12:00:00Z",
      uniqueSessions: 4,
      totalRequests: 12,
      activeUsers: 3,
      peakActiveAt: "2026-05-01T12:18:00Z",
      previousTimestamp: "2026-04-30T12:00:00Z",
      previousSessions: 2,
      previousRequests: 5,
      previousActiveUsers: 1,
    },
  ]);
  const lines = csv.split("\n");
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^Időpont \(Budapest\),Egyedi munkamenetek,Összes kérés/);
  assert.match(lines[1], /,4,12,3,/);
  assert.match(lines[1], /,2,5,1$/);
});

test("loadSavedSeries and saveSeries round-trip safely and recover from corrupt data", async () => {
  const { DEFAULT_TRAFFIC_SERIES, loadSavedSeries, saveSeries } = await import("../utils/traffic.ts");
  const mem = new Map();
  const storage = {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => mem.set(k, v),
  };
  assert.deepEqual(loadSavedSeries(storage), DEFAULT_TRAFFIC_SERIES);
  saveSeries({ uniqueSessions: true, totalRequests: false, activeUsers: true, previous: false }, storage);
  assert.deepEqual(loadSavedSeries(storage), {
    uniqueSessions: true,
    totalRequests: false,
    activeUsers: true,
    previous: false,
  });
  mem.set("webstats-traffic-series", "{broken json");
  assert.deepEqual(loadSavedSeries(storage), DEFAULT_TRAFFIC_SERIES);
});

test("normalizeExternalSiteUrl and siteInitials validate domains safely", async () => {
  const { normalizeExternalSiteUrl, siteInitials } = await import("../utils/site.ts");
  assert.equal(normalizeExternalSiteUrl("irodalomerettsegi.hu"), "https://irodalomerettsegi.hu");
  assert.equal(normalizeExternalSiteUrl("https://www.Example.HU/path"), "https://www.example.hu");
  assert.equal(normalizeExternalSiteUrl("localhost"), null);
  assert.equal(normalizeExternalSiteUrl("127.0.0.1"), null);
  assert.equal(normalizeExternalSiteUrl("http://192.168.1.5"), null);
  assert.equal(normalizeExternalSiteUrl("internal.local"), null);
  assert.equal(siteInitials("irodalomerettsegi.hu"), "IR");
  assert.equal(siteInitials("www.bnbdevelopment.hu"), "BN");
  assert.equal(siteInitials(""), "∑");
});
