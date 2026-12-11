// Run: npx tsx --test src/lib/scout.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { baseSlug, buildScoutConfig, firstProductId, parseKeywords, parseScoutForm, slugCandidate } from "./scout";

const form = (over: Record<string, string | string[]> = {}) => {
  const fd = new FormData();
  const base: Record<string, string | string[]> = {
    brand: "demo-cleaning", niche: "office and commercial cleaning", keywords: "office cleaning\ncommercial cleaning",
    country: "GB", markets: ["IE", "US", "GB"], city: "Leeds", apify_cap_usd: "0.5", auto_approve_usd: "2",
    ad_offer: "first clean free", ad_offer_style: "bold text", ad_angle: "  ", ad_format: "ignored",
  };
  for (const [k, v] of Object.entries({ ...base, ...over })) for (const x of [v].flat()) fd.append(k, x);
  return fd;
};

test("slugs: city first, hyphens, never 'new', numbered after the first", () => {
  assert.equal(baseSlug("Office & Commercial Cleaning", "Leeds", "GB"), "leeds-office-commercial-cleaning");
  assert.equal(baseSlug("Plumbing", null, "IE"), "ie-plumbing");
  assert.equal(baseSlug("", null, ""), "campaign");
  assert.notEqual(baseSlug("new", "", ""), "new");
  assert.equal(slugCandidate("a", 1), "a");
  assert.equal(slugCandidate("a", 3), "a-3");
});

test("keywords split on commas and lines, trimmed and deduped", () => {
  assert.deepEqual(parseKeywords(" a, b\nA ,, c "), ["a", "b", "c"]);
  assert.deepEqual(parseKeywords(" , "), []);
});

test("form: valid input, home removed from markets, blank ad fields dropped", () => {
  const r = parseScoutForm(form());
  assert.ok("value" in r);
  assert.deepEqual(r.value.markets, ["IE", "US"]);
  assert.deepEqual(r.value.adWanted, { offer: "first clean free", offer_style: "bold text" });
  assert.equal(r.value.apifyCapUsd, 0.5);
});

test("form: rejects caps outside 0.10-2.00, no keywords, unknown countries", () => {
  assert.ok("error" in parseScoutForm(form({ apify_cap_usd: "5" })));
  assert.ok("error" in parseScoutForm(form({ apify_cap_usd: "0.05" })));
  assert.ok("error" in parseScoutForm(form({ keywords: " , " })));
  assert.ok("error" in parseScoutForm(form({ country: "XX" })));
  assert.ok("error" in parseScoutForm(form({ markets: ["ZZ"] })));
  assert.ok("error" in parseScoutForm(form({ auto_approve_usd: "99" })));
});

test("config has the Leeds keys; empty city and product are left out", () => {
  const r = parseScoutForm(form({ city: "" }));
  assert.ok("value" in r);
  const cfg = buildScoutConfig("gb-x", r.value, null);
  assert.equal(cfg.platform, "meta");
  assert.equal(cfg.home_watch, 14);
  assert.ok(!("city" in cfg) && !("product" in cfg));
  assert.equal(buildScoutConfig("gb-x", r.value, "office-cleaning").product, "office-cleaning");
  assert.equal(firstProductId({ products: [{ id: "main" }] }), "main");
  assert.equal(firstProductId({ products: [] }), null);
});

test("form: limits are optional and default when not posted", () => {
  const r = parseScoutForm(form({ apify_cap_usd: "", auto_approve_usd: "" }));
  assert.ok("value" in r);
  assert.equal(r.value.apifyCapUsd, 0.5);
  assert.equal(r.value.autoApproveUsd, 2);
});
