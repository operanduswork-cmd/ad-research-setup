// Run: npx tsx --test src/lib/wizard.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  clock, filterKey, isActive, isWaitingForRunner, labelColor, mixFromShots, mixSummary, mmss, postParts, readPlan,
  shotTimeline, statusLabel, timelineLegend, timeTicks, utc, utcDay, utcTime, wizardState,
} from "./wizard";

test("wizardState maps mode + status, old rows default to making", () => {
  assert.equal(wizardState({ mode: "breakdown", status: "queued" }), "breaking_down");
  assert.equal(wizardState({ mode: "breakdown", status: "running" }), "breaking_down");
  assert.equal(wizardState({ mode: "breakdown", status: "ready" }), "ready");
  assert.equal(wizardState({ mode: "make", status: "queued" }), "making");
  assert.equal(wizardState({ mode: null, status: "running" }), "making");
  assert.equal(wizardState({ mode: "make", status: "approved" }), "making");
  assert.equal(wizardState({ mode: "make", status: "needs_approval" }), "needs_approval");
  assert.equal(wizardState({ mode: "make", status: "done" }), "done");
  assert.equal(wizardState({ mode: "breakdown", status: "failed" }), "failed");
  assert.equal(wizardState({ mode: "make", status: "running", stalled: true }), "stalled");
  assert.equal(filterKey("stalled"), "failed");
});

test("statusLabel shows the AI-shot price only when known", () => {
  assert.equal(statusLabel({ mode: "make", status: "needs_approval", priceUsd: 3.5 }), "Needs your OK $3.50");
  assert.equal(statusLabel({ mode: "make", status: "needs_approval", priceUsd: null }), "Needs your OK");
  assert.equal(statusLabel({ mode: "breakdown", status: "running" }), "Breaking down…");
  assert.equal(statusLabel({ mode: "make", status: "done" }), "Video ready");
});

test("isActive polls queued/running/approved but not stalled or finished", () => {
  assert.equal(isActive({ status: "queued" }), true);
  assert.equal(isActive({ status: "approved" }), true);
  assert.equal(isActive({ status: "running", stalled: true }), false);
  assert.equal(isActive({ status: "ready" }), false);
  assert.equal(isActive({ status: "needs_approval" }), false);
});

test("isWaitingForRunner only for queued jobs whose step says waiting", () => {
  assert.equal(isWaitingForRunner({ status: "queued", step: "waiting: the cloud worker isn't connected yet" }), true);
  assert.equal(isWaitingForRunner({ status: "queued", step: "starting the cloud worker" }), false);
  assert.equal(isWaitingForRunner({ status: "running", step: "waiting for Higgsfield" }), false);
  assert.equal(isWaitingForRunner({ status: "queued", step: null }), false);
});

test("shotTimeline: empty input", () => {
  assert.deepEqual(shotTimeline([], 10), { total: 10, segments: [] });
  assert.deepEqual(shotTimeline([]), { total: 0, segments: [] });
});

test("shotTimeline: sorted, contiguous shots sum to 100%", () => {
  const { total, segments } = shotTimeline([
    { shotId: "b", idx: 2, start: 4, end: 10, label: "ai_video" },
    { shotId: "a", idx: 1, start: 0, end: 4, label: "live_action" },
  ]);
  assert.equal(total, 10);
  assert.deepEqual(segments.map((s) => s.shotId), ["a", "b"]);
  assert.equal(segments[0].left, 0);
  assert.ok(Math.abs(segments[0].width - 40) < 1e-9);
  assert.ok(Math.abs(segments[1].left - 40) < 1e-9);
  assert.ok(Math.abs(segments.reduce((s, x) => s + x.width, 0) - 100) < 1e-9);
  assert.equal(segments[0].name, "Filmed");
});

test("shotTimeline: gaps, zero-length shots and overruns stay inside the strip", () => {
  const { total, segments } = shotTimeline(
    [
      { shotId: "a", idx: 1, start: 0, end: 2, label: "live_action" },
      { shotId: "z", idx: 2, start: 5, end: 5, label: "static_hold" },
      { shotId: "c", idx: 3, start: 6, end: 12, label: "ai_video" },
    ],
    10,
  );
  assert.equal(total, 12); // duration shorter than the last shot: the strip grows
  const z = segments.find((s) => s.shotId === "z")!;
  assert.ok(z.width > 0);
  assert.equal(z.seconds, 0);
  for (const s of segments) assert.ok(s.left >= 0 && s.left + s.width <= 100 + 1e-9);
});

test("mixFromShots and mixSummary", () => {
  const mix = mixFromShots([
    { start: 0, end: 3, label: "live_action" },
    { start: 3, end: 4, label: "ai_video" },
    { start: 4, end: 6, label: "live_action" },
  ]);
  assert.equal(mix[0].label, "live_action");
  assert.ok(Math.abs(mix[0].ratio - 5 / 6) < 1e-9);
  assert.equal(mixSummary(mix), "Filmed 83% · AI video 17%");
  assert.deepEqual(mixFromShots([]), []);
  assert.equal(mixSummary(null), "");
});

test("clock, utc and utcTime are fixed formats", () => {
  assert.equal(clock(3.24), "0:03.2");
  assert.equal(clock(65), "1:05.0");
  assert.equal(clock(null), "");
  assert.equal(utc("2026-12-04T10:22:33.000Z"), "2026-12-04 10:22 UTC");
  assert.equal(utc(new Date("2026-01-02T03:04:05Z")), "2026-01-02 03:04 UTC");
  assert.equal(utcTime("2026-12-04T10:22:33.000Z"), "10:22:33");
});

test("postParts splits owner to-dos from the script and drops empty parts", () => {
  const parts = postParts(
    "Book now",
    [
      { start: 0, end: 2, source: "old", text: "New line" },
      { start: 2, end: 3, source: "old", text: "NEEDS FROM OWNER: a photo of the shop" },
    ],
    [{ t0: 0, t1: 1.5, kind: "hook", source: "x", text: "Hi", skip: false }, { t0: 1, t1: 2, kind: "x", source: "x", text: "skip", skip: true }],
    ["logo file"],
  );
  assert.deepEqual(parts.map((p) => p.title), ["Post description", "On-screen text", "Script (new words)", "What to do before posting"]);
  assert.deepEqual(parts[1].lines, ["0:00.0–0:01.5  Hi"]);
  assert.deepEqual(parts[2].lines, ["New line"]);
  assert.deepEqual(parts[3].lines, ["logo file", "a photo of the shop"]);
  assert.deepEqual(postParts(null, null, null, null), []);
});

test("readPlan tolerates missing or odd fields", () => {
  assert.equal(readPlan(null), null);
  assert.deepEqual(readPlan({})!.shots, []);
  const p = readPlan({ shots: [{ id: "s1", start: 0, end: 1, label: "ai_video" }, null], needs_from_owner: ["x", 3], caption_style: 5 })!;
  assert.equal(p.shots.length, 1);
  assert.deepEqual(p.needs_from_owner, ["x"]);
  assert.equal(p.caption_style, undefined);
});

test("labelColor groups labels into four hues plus a neutral", () => {
  assert.equal(labelColor("live_action"), labelColor("film_footage"));
  assert.equal(labelColor("ai_video"), labelColor("avatar"));
  assert.equal(labelColor("cg_3d"), labelColor("stop_motion"));
  assert.equal(labelColor("still_motion"), labelColor("static_hold"));
  assert.equal(labelColor("screen_capture"), labelColor(null));
  assert.equal(labelColor("nonsense"), labelColor(undefined));
  const hues = new Set(["live_action", "ai_video", "cg_3d", "still_motion", "screen_capture"].map(labelColor));
  assert.equal(hues.size, 5);
});

test("timelineLegend sums seconds per label, longest first", () => {
  const { segments } = shotTimeline([
    { shotId: "a", idx: 1, start: 0, end: 2, label: "ai_video" },
    { shotId: "b", idx: 2, start: 2, end: 6, label: "live_action" },
    { shotId: "c", idx: 3, start: 6, end: 7, label: "ai_video" },
  ]);
  const legend = timelineLegend(segments);
  assert.deepEqual(legend.map((l) => [l.label, l.seconds]), [["live_action", 4], ["ai_video", 3]]);
});

test("timeTicks steps by 5s, wider for long ads", () => {
  assert.deepEqual(timeTicks(24), [0, 5, 10, 15, 20]);
  assert.deepEqual(timeTicks(0), []);
  assert.deepEqual(timeTicks(90), [0, 10, 20, 30, 40, 50, 60, 70, 80, 90]);
  assert.ok(timeTicks(600).length <= 11);
});

test("mmss and utcDay are fixed formats", () => {
  assert.equal(mmss(24.4), "0:24");
  assert.equal(mmss(80), "1:20");
  assert.equal(mmss(null), "");
  assert.equal(utcDay("2026-12-04T23:59:00.000Z"), "4 Dec 2026");
  assert.equal(utcDay(new Date("2026-01-02T03:04:05Z")), "2 Jan 2026");
  assert.equal(utcDay(null), "");
});
