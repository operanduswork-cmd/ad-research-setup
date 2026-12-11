// Run: npx tsx --test src/lib/chartMath.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { binLabel, clip, dateLabel, jitter, logPos, logTicks, pct } from "./chartMath";

test("logPos maps 1..max onto 0..1 and clamps", () => {
  assert.equal(logPos(1, 648), 0);
  assert.equal(logPos(648, 648), 1);
  assert.equal(logPos(0, 648), 0);
  assert.equal(logPos(9999, 648), 1);
  assert.ok(Math.abs(logPos(53, 648) - Math.log(53) / Math.log(648)) < 1e-12);
});

test("logPos never divides by zero", () => {
  assert.equal(logPos(1, 1), 0);
  assert.equal(logPos(0, 0), 0);
  assert.equal(logPos(5, Number.NaN), 0);
});

test("logTicks keeps fixed ticks below max and ends at max", () => {
  assert.deepEqual(logTicks(648), [1, 7, 30, 90, 180, 365, 648]);
  assert.deepEqual(logTicks(5), [1, 5]);
  assert.deepEqual(logTicks(1), [1]);
  assert.deepEqual(logTicks(0), [1]);
});

test("logTicks drops a tick that would collide with max", () => {
  const t = logTicks(380);
  assert.equal(t.at(-1), 380);
  assert.ok(!t.includes(365));
  assert.ok(t.includes(180));
});

test("jitter is stable and in 0..1", () => {
  assert.equal(jitter("abc"), jitter("abc"));
  assert.notEqual(jitter("abc"), jitter("abd"));
  for (const id of ["", "1", "123456789012345", "x".repeat(200)]) {
    const j = jitter(id);
    assert.ok(j >= 0 && j < 1);
  }
});

test("dateLabel formats ISO dates and passes others through", () => {
  assert.equal(dateLabel("2026-11-23 02:14"), "23 Nov 2026");
  assert.equal(dateLabel("2026-01-05"), "5 Jan 2026");
  assert.equal(dateLabel("yesterday"), "yesterday");
  assert.equal(dateLabel("2026-13-01"), "2026-13-01");
});

test("binLabel spaces the unit", () => {
  assert.equal(binLabel({ from: 0, to: 30 }), "0–29 d");
  assert.equal(binLabel({ from: 365, to: null }), "365+ d");
});

test("clip and pct", () => {
  assert.equal(clip("Chisto Professional cleaning", 7), "Chisto…");
  assert.equal(clip("Short", 10), "Short");
  assert.equal(pct(81, 585), "14%");
  assert.equal(pct(1, 500), "<1%");
  assert.equal(pct(0, 10), "0%");
  assert.equal(pct(5, 0), null);
  assert.equal(pct(null, 10), null);
});
