// Run: npx tsx --test src/lib/adStats.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, ctaLabel, GROUPS, groupMeta, searchAds, dayBins, daysBetween, filterAds, runSpan, longevity, median, shapeOf, sortAds, sortByColumn, summarize, tally, toAdView, type AdView } from "./adStats";

const ad = (over: Partial<AdView>): AdView => ({
  adId: "x", group: "skipped", rank: 1, page: "P", market: "GB", marketName: "UK", started: null, days: null, versions: 1,
  liveAds: null, likes: null, platforms: [], seconds: null, width: 720, height: 1280, cta: null, body: null, transcript: null,
  libraryUrl: null, pageUrl: null, strip: null, video: null, score: null, scores: {}, fitWhy: null, why: null, steal: null,
  verdict: null, service: null, job: null, ...over,
});

test("daysBetween counts whole days and never goes negative", () => {
  assert.equal(daysBetween("2026-04-10", "2026-11-23"), 227);
  assert.equal(daysBetween("2026-11-23", "2026-11-01"), 0);
  assert.equal(daysBetween("nonsense", "2026-11-01"), null);
});

test("median handles odd, even and empty", () => {
  assert.equal(median([5, 1, 3]), 3);
  assert.equal(median([1, 2, 3, 10]), 3);
  assert.equal(median([]), null);
});

test("dayBins puts every ad in exactly one bin", () => {
  const bins = dayBins([0, 29, 30, 120, 227, 400]);
  assert.equal(bins.reduce((s, b) => s + b.count, 0), 6);
  assert.equal(bins[0].count, 2);
  assert.equal(bins.at(-1)!.count, 1);
  assert.equal(bins.at(-1)!.label, "365d+");
});

test("tally sorts by count", () => {
  assert.deepEqual(tally(["a", "b", "b"]), [{ key: "b", count: 2 }, { key: "a", count: 1 }]);
});

test("shapeOf", () => {
  assert.equal(shapeOf(720, 1280), "vertical");
  assert.equal(shapeOf(720, 720), "square");
  assert.equal(shapeOf(1280, 720), "landscape");
  assert.equal(shapeOf(null, null), "vertical");
});

test("longevity keeps one row per advertiser, longest first", () => {
  const rows = longevity([ad({ page: "A", days: 10 }), ad({ page: "A", days: 90 }), ad({ page: "B", days: 227 }), ad({ page: "C" })]);
  assert.deepEqual(rows.map((r) => [r.page, r.days]), [["B", 227], ["A", 90]]);
});

test("summarize reads campaign stats and finds the longest ad", () => {
  const s = summarize([ad({ page: "All Pro", days: 227 }), ad({ days: 48 }), ad({ days: 118 })], { ads_found: 585, relevant: 81, advertisers: 40, markets: ["GB", "AU"], time: "2026-11-23 02:14" });
  assert.equal(s.scanned, 585);
  assert.equal(s.longestDays, 227);
  assert.equal(s.longestPage, "All Pro");
  assert.equal(s.medianDays, 118);
  assert.deepEqual(s.markets, ["UK", "Australia"]);
  assert.equal(s.watched, 3);
  assert.equal(summarize([ad({ group: "remake" }), ad({ group: "unscored" }), ad({ group: "unscored" })], null).watched, 1);
});

test("sortAds and filterAds", () => {
  const list = [ad({ adId: "1", days: 5, rank: 1, group: "remake" }), ad({ adId: "2", days: 50, rank: 2, platforms: ["THREADS"] })];
  assert.deepEqual(sortAds(list, "days").map((a) => a.adId), ["2", "1"]);
  assert.deepEqual(sortAds(list, "rank").map((a) => a.adId), ["1", "2"]);
  // rank restarts per list: a flat rank sort goes list by list (GROUPS order), then rank.
  const mixed = [
    ad({ adId: "s1", group: "skipped", rank: 1 }), ad({ adId: "r2", group: "remake", rank: 2 }),
    ad({ adId: "u9", group: "unscored", rank: 9 }), ad({ adId: "h1", group: "steal_hook", rank: 1 }), ad({ adId: "r1", group: "remake", rank: 1 }),
  ];
  assert.deepEqual(sortAds(mixed, "rank").map((a) => a.adId), ["r1", "r2", "h1", "s1", "u9"]);
  assert.deepEqual(sortAds(mixed, "rank", "asc").map((a) => a.adId), ["u9", "s1", "h1", "r2", "r1"]);
  assert.deepEqual(sortByColumn(mixed, "days").map((a) => a.adId), ["r1", "r2", "h1", "s1", "u9"]);
  assert.deepEqual(filterAds(list, { groups: ["remake"], markets: [], platforms: [], shapes: [] }).map((a) => a.adId), ["1"]);
  assert.deepEqual(filterAds(list, { groups: [], markets: [], platforms: ["THREADS"], shapes: [] }).map((a) => a.adId), ["2"]);
});

test("toAdView maps a scout_ads row, judge strings to numbers, unknown list to skipped", () => {
  const v = toAdView(
    {
      adId: "9", list: "dropped", rank: 3, page: "All Pro Cleaners", market: "AU", days: 227, versions: null, liveAds: 1,
      seconds: 22, shape: "720x1280", cta: "Book now", body: null, transcript: null, libraryUrl: "u", strip: "k.jpg", video: null,
      judge: { fit: "2", hook: "4", why: "w" }, score: 0.52, verdict: null,
      data: { started: "2026-04-10", platforms: ["FACEBOOK"], likes: 43, variants: 1 },
    },
    (k) => (k ? `/f/${k}` : null),
    null,
  );
  assert.equal(v.group, "skipped");
  assert.equal(v.marketName, "Australia");
  assert.equal(v.scores.fit, 2);
  assert.equal(v.scores.hook, 4);
  assert.equal(v.strip, "/f/k.jpg");
  assert.equal(v.video, null);
  assert.equal(v.started, "2026-04-10");
  assert.equal(v.likes, 43);
  assert.equal(v.versions, 1);
  assert.equal(v.width, 720);
});

test("runSpan ends at started + days (the scout date), not today", () => {
  assert.equal(addDays("2026-04-10", 227), "2026-11-23");
  assert.equal(addDays("bad", 1), null);
  assert.deepEqual(runSpan("2026-04-10", 227), { start: "2026-04-10", end: "2026-11-23", days: 227 });
  assert.deepEqual(runSpan(null, 10), { start: "2026-11-13", end: "2026-11-23", days: 10 });
  assert.deepEqual(runSpan("2026-11-03", null), { start: "2026-11-03", end: "2026-11-23", days: 20 });
  assert.deepEqual(runSpan(null, null), { start: null, end: "2026-11-23", days: null });
});

test("ctaLabel", () => {
  assert.equal(ctaLabel("LEARN_MORE"), "Learn more");
  assert.equal(ctaLabel(null), null);
  assert.equal(ctaLabel(""), null);
});

test("sortByColumn sorts both ways with missing values last", () => {
  const ads = [
    ad({ adId: "a", rank: 1, likes: 50, started: "2026-03-01" }),
    ad({ adId: "b", rank: 2, likes: null, started: null }),
    ad({ adId: "c", rank: 3, likes: 900, started: "2026-01-15" }),
    ad({ adId: "d", rank: 4, likes: 50, started: "2026-06-30" }),
  ];
  const ids = (xs: AdView[]) => xs.map((x) => x.adId).join("");
  assert.equal(ids(sortByColumn(ads, "likes", "desc")), "cadb");
  assert.equal(ids(sortByColumn(ads, "likes", "asc")), "adcb");
  assert.equal(ids(sortByColumn(ads, "started", "desc")), "dacb");
  assert.equal(ids(sortByColumn(ads, "started", "asc")), "cadb");
  assert.equal(ids(sortByColumn(ads, "score")), "abcd");
});

test("compactNum is deterministic", async () => {
  const { compactNum } = await import("./adStats");
  assert.equal(compactNum(37300), "37.3k");
  assert.equal(compactNum(950), "950");
  assert.equal(compactNum(2_500_000), "2.5m");
  assert.equal(compactNum(null), null);
});

const row = (over: Record<string, unknown>) => ({
  adId: "1", list: "remake", rank: 1, page: "P", market: "GB", days: null, versions: null, liveAds: null, seconds: null,
  shape: null, cta: null, body: null, transcript: null, libraryUrl: null, strip: null, video: "v.mp4",
  judge: null, score: null, verdict: null, data: {}, ...over,
}) as Parameters<typeof toAdView>[0];

test("GROUPS order and the unscored group", () => {
  assert.deepEqual(GROUPS.map((g) => g.key), ["remake", "steal_hook", "steal_look", "skipped", "unscored"]);
  assert.equal(groupMeta("unscored").short, "Unscored");
  assert.equal(groupMeta("bogus" as never).key, "skipped");
});

test("toAdView maps list unscored, keeps null scores and the text-judge verdict", () => {
  const v = toAdView(row({ list: "unscored", verdict: "Gutter cleaning in Leeds, relevant" }), (k) => (k ? `/f/${k}` : null), null);
  assert.equal(v.group, "unscored");
  assert.equal(v.score, null);
  assert.deepEqual(v.scores, {});
  assert.equal(v.why, null);
  assert.equal(v.verdict, "Gutter cleaning in Leeds, relevant");
  assert.equal(v.video, "/f/v.mp4");
  for (const list of ["remake", "steal_hook", "steal_look", "skipped"]) assert.equal(toAdView(row({ list }), () => null, null).group, list);
  assert.equal(toAdView(row({ list: "something_new" }), () => null, null).group, "skipped");
});

test("searchAds matches advertiser, service, body and transcript; all terms must match", () => {
  const ads = [
    ad({ adId: "a", page: "All Pro Cleaners", service: "Gutter cleaning" }),
    ad({ adId: "b", page: "Shine Co", body: "Window cleaning in LEEDS" }),
    ad({ adId: "c", page: "Quiet", transcript: "we clean gutters fast" }),
  ];
  const ids = (xs: AdView[]) => xs.map((x) => x.adId).join("");
  assert.equal(ids(searchAds(ads, "")), "abc");
  assert.equal(ids(searchAds(ads, null)), "abc");
  assert.equal(ids(searchAds(ads, "gutter")), "ac");
  assert.equal(ids(searchAds(ads, "leeds window")), "b");
  assert.equal(ids(searchAds(ads, "all pro")), "a");
  assert.equal(ids(searchAds(ads, "nothing")), "");
});

test("toAdView: the home market takes the campaign's country", () => {
  const row = { adId: "1", list: "remake", rank: 1, page: "P", market: "home", days: 1, versions: 1, liveAds: 1, seconds: 10,
    shape: "720x1280", cta: null, body: null, transcript: null, libraryUrl: null, strip: null, video: null, judge: null,
    score: null, verdict: null, data: {} };
  assert.equal(toAdView(row, () => null, null, "US").marketName, "USA");
  assert.equal(toAdView(row, () => null, null, "AU").marketName, "Australia");
  assert.equal(toAdView(row, () => null, null).marketName, "UK");
  assert.equal(toAdView({ ...row, market: "IE" }, () => null, null, "US").marketName, "Ireland");
});
