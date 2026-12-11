/**
 * Plain, serializable view of a scouted ad for the campaign page, plus pure helpers for its stats and charts.
 * Shared contract between the server page (builds AdView rows) and the client components (render them).
 * Nothing here estimates spend: Meta doesn't publish spend for commercial ads, so it isn't shown.
 */

export type Group = "remake" | "steal_hook" | "steal_look" | "skipped" | "unscored";

export type Scores = {
  fit?: number; relevance?: number; hook?: number; offer?: number; cta?: number;
  production?: number; mute?: number; honesty_risk?: number;
};

export type JobView = {
  id: number;
  /** "breakdown" (Move to Ad Wizard: free shot breakdown) or "make" (the full video). */
  mode: string;
  status: string;
  step: string | null;
  error: string | null;
  priceUsd: number | null;
  generationId: string | null;
  logCount: number;
  stalled: boolean;
};

export type AdView = {
  adId: string;
  group: Group;
  rank: number;
  page: string;
  market: string | null;      // "GB" | "IE" | "US" | "AU" | "CA" | "home" ...
  marketName: string;          // "UK", "Ireland", ...
  started: string | null;      // ISO date the ad started running (yyyy-mm-dd)
  days: number | null;         // days running as of the scout date
  versions: number;            // ad versions under this ad (Meta "collation")
  liveAds: number | null;      // live ads on the advertiser's page
  likes: number | null;        // page likes
  platforms: string[];         // "FACEBOOK" | "INSTAGRAM" | "MESSENGER" | "THREADS" | "WHATSAPP" | "AUDIENCE_NETWORK"
  seconds: number | null;
  width: number | null;
  height: number | null;
  cta: string | null;
  body: string | null;
  transcript: string | null;
  libraryUrl: string | null;
  pageUrl: string | null;
  strip: string | null;        // /f/... URL of a 9-frame horizontal strip
  video: string | null;        // /f/... URL of the ad video (shortlisted ads only)
  score: number | null;        // 0..1 overall
  scores: Scores;
  fitWhy: string | null;
  why: string | null;
  steal: string | null;
  verdict: string | null;
  service: string | null;
  job: JobView | null;
};

export const GROUPS: { key: Group; title: string; short: string; sub: string; tone: string }[] = [
  { key: "remake", title: "Remake", short: "Remake", sub: "Close to the ad you want. Make it for your brand.", tone: "#16a34a" },
  { key: "steal_hook", title: "Steal the hook", short: "Hook", sub: "The opening is worth borrowing.", tone: "#f97316" },
  { key: "steal_look", title: "Steal the look", short: "Look", sub: "The footage or caption style is worth copying.", tone: "#8b5cf6" },
  { key: "skipped", title: "Watched, left out", short: "Left out", sub: "Watched by Claude but not a fit.", tone: "#94a3b8" },
  { key: "unscored", title: "Not scored yet", short: "Unscored", sub: "Relevant to the niche, not yet watched and scored by Claude.", tone: "#a8a29e" },
];

export const groupMeta = (g: Group) => GROUPS.find((x) => x.key === g) ?? GROUPS.find((x) => x.key === "skipped")!;

export const MARKET_NAMES: Record<string, string> = { home: "UK", GB: "UK", IE: "Ireland", US: "USA", AU: "Australia", CA: "Canada" };
export const MARKET_FLAGS: Record<string, string> = { UK: "🇬🇧", Ireland: "🇮🇪", USA: "🇺🇸", Australia: "🇦🇺", Canada: "🇨🇦" };

export const PLATFORM_NAMES: Record<string, string> = {
  FACEBOOK: "Facebook", INSTAGRAM: "Instagram", MESSENGER: "Messenger", THREADS: "Threads",
  WHATSAPP: "WhatsApp", AUDIENCE_NETWORK: "Audience Network",
};

export const SCORE_NAMES: { key: keyof Scores; name: string; invert?: boolean }[] = [
  { key: "fit", name: "Match to yours" },
  { key: "relevance", name: "Relevance" },
  { key: "hook", name: "Hook" },
  { key: "offer", name: "Offer" },
  { key: "cta", name: "Call to action" },
  { key: "production", name: "Production" },
  { key: "mute", name: "Works on mute" },
  { key: "honesty_risk", name: "Honesty risk", invert: true },
];

export type Shape = "vertical" | "square" | "landscape";

export function shapeOf(w?: number | null, h?: number | null): Shape {
  if (!w || !h) return "vertical";
  const r = h / w;
  return r > 1.2 ? "vertical" : r > 0.85 ? "square" : "landscape";
}

const num = (v: unknown): number | null => {
  const n = typeof v === "string" ? Number(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) ? n : null;
};

/** Days between an ISO start date and a reference date (both taken at UTC midnight). */
export function daysBetween(startIso: string, refIso: string): number | null {
  const a = Date.parse(startIso.slice(0, 10) + "T00:00:00Z");
  const b = Date.parse(refIso.slice(0, 10) + "T00:00:00Z");
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

export function median(xs: number[]): number | null {
  const s = xs.filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

/** Fixed-width bins for the days-running histogram. Every ad lands in exactly one bin. */
export function dayBins(days: number[], edges = [0, 30, 60, 90, 180, 365]): { label: string; from: number; to: number | null; count: number }[] {
  const bins = edges.map((from, i) => ({
    from,
    to: i + 1 < edges.length ? edges[i + 1] : null,
    label: i + 1 < edges.length ? `${from}–${edges[i + 1] - 1}d` : `${from}d+`,
    count: 0,
  }));
  for (const d of days) {
    if (!Number.isFinite(d)) continue;
    const b = bins.findLast((x) => d >= x.from) ?? bins[0];
    b.count++;
  }
  return bins;
}

/** Count of values, most common first; ties keep first-seen order. */
export function tally(values: string[]): { key: string; count: number }[] {
  const m = new Map<string, number>();
  for (const v of values) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m.entries()].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count);
}

/** Top advertisers by their longest-running ad. One row per advertiser. */
export function longevity(ads: AdView[], top = 5): { page: string; days: number; adId: string; market: string }[] {
  const best = new Map<string, AdView>();
  for (const a of ads) {
    if (a.days == null) continue;
    const cur = best.get(a.page);
    if (!cur || (cur.days ?? -1) < a.days) best.set(a.page, a);
  }
  return [...best.values()]
    .sort((a, b) => (b.days ?? 0) - (a.days ?? 0))
    .slice(0, top)
    .map((a) => ({ page: a.page, days: a.days ?? 0, adId: a.adId, market: a.marketName }));
}

export type CampaignSummary = {
  scanned: number | null;
  relevant: number | null;
  advertisers: number | null;
  watched: number;
  longestDays: number | null;
  longestPage: string | null;
  medianDays: number | null;
  markets: string[];
  scoutedAt: string | null;
};

export function summarize(ads: AdView[], stats: Record<string, unknown> | null | undefined): CampaignSummary {
  const s = stats ?? {};
  const withDays = ads.filter((a) => a.days != null);
  const longest = withDays.reduce<AdView | null>((m, a) => (!m || (a.days ?? 0) > (m.days ?? 0) ? a : m), null);
  return {
    scanned: num(s.ads_found),
    relevant: num(s.relevant),
    advertisers: num(s.advertisers),
    // "Unscored" ads were kept by the text check but never watched by Claude.
    watched: ads.filter((a) => a.group !== "unscored").length,
    longestDays: longest?.days ?? null,
    longestPage: longest?.page ?? null,
    medianDays: median(withDays.map((a) => a.days as number)),
    markets: Array.isArray(s.markets) ? (s.markets as string[]).map((m) => MARKET_NAMES[m] ?? m) : [],
    scoutedAt: typeof s.time === "string" ? s.time : null,
  };
}

export type SortKey = "days" | "score" | "versions" | "rank";

/**
 * Overall rank order. `rank` restarts at 1 in each list (campaign_export numbers each list separately),
 * so a flat list must order by list first (GROUPS order), then rank within the list.
 */
const groupIdx = (g: Group) => {
  const i = GROUPS.findIndex((x) => x.key === g);
  return i < 0 ? GROUPS.length : i;
};
export const byRank = (a: AdView, b: AdView) => groupIdx(a.group) - groupIdx(b.group) || a.rank - b.rank;

export function sortAds(ads: AdView[], key: SortKey, dir: "asc" | "desc" = "desc"): AdView[] {
  const val = (a: AdView): number =>
    key === "days" ? a.days ?? -1 : key === "score" ? a.score ?? -1 : key === "versions" ? a.versions : 0;
  const out = [...ads].sort((a, b) => val(b) - val(a) || byRank(a, b));
  return dir === "desc" ? out : out.reverse();
}

export type Filters = { groups: Group[]; markets: string[]; platforms: string[]; shapes: Shape[] };

export function filterAds(ads: AdView[], f: Filters): AdView[] {
  return ads.filter(
    (a) =>
      (!f.groups.length || f.groups.includes(a.group)) &&
      (!f.markets.length || f.markets.includes(a.marketName)) &&
      (!f.platforms.length || f.platforms.some((p) => a.platforms.includes(p))) &&
      (!f.shapes.length || f.shapes.includes(shapeOf(a.width, a.height))),
  );
}

/**
 * Free-text search over advertiser, service, post text and transcript. Case-insensitive;
 * every whitespace-separated term must appear somewhere. An empty query keeps every ad.
 */
export function searchAds(ads: AdView[], q: string | null | undefined): AdView[] {
  const terms = (q ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return ads;
  return ads.filter((a) => {
    const hay = [a.page, a.service, a.body, a.transcript].filter(Boolean).join("\n").toLowerCase();
    return terms.every((t) => hay.includes(t));
  });
}

/** Build an AdView from a scout_ads row (server side). `fileUrl` turns a Blob key into a /f/ URL. */
export function toAdView(
  row: {
    adId: string; list: string; rank: number; page: string | null; market: string | null; days: number | null;
    versions: number | null; liveAds: number | null; seconds: number | null; shape: string | null; cta: string | null;
    body: string | null; transcript: string | null; libraryUrl: string | null; strip: string | null; video: string | null;
    judge: Record<string, unknown> | null; score: number | null; verdict: string | null; data: Record<string, unknown>;
  },
  fileUrl: (k?: string | null) => string | null,
  job: JobView | null,
  /** The campaign's home country code: the scout stores home-market ads as market "home". */
  home?: string | null,
): AdView {
  const d = row.data ?? {};
  const j = row.judge ?? (d.judge as Record<string, unknown>) ?? {};
  const [sw, sh] = (row.shape ?? "").split("x").map(Number);
  const market = row.market ?? (typeof d.market === "string" ? d.market : null);
  const scores: Scores = {};
  for (const { key } of SCORE_NAMES) {
    const v = num(j[key]);
    if (v != null) scores[key] = v;
  }
  const group = (["remake", "steal_hook", "steal_look", "unscored"].includes(row.list) ? row.list : "skipped") as Group;
  return {
    adId: row.adId,
    group,
    rank: row.rank,
    page: row.page ?? String(d.page ?? "Unknown advertiser"),
    market,
    marketName: (() => {
      const code = market === "home" ? (home || "GB") : market;
      return MARKET_NAMES[code ?? ""] ?? code ?? "?";
    })(),
    started: typeof d.started === "string" ? d.started.slice(0, 10) : null,
    days: row.days ?? num(d.days),
    versions: Math.max(1, row.versions ?? num(d.variants) ?? 1),
    liveAds: row.liveAds ?? num(d.page_live_ads),
    likes: num(d.likes),
    platforms: Array.isArray(d.platforms) ? (d.platforms as string[]) : [],
    seconds: row.seconds ?? num(d.seconds),
    width: num(d.w) ?? (Number.isFinite(sw) ? sw : null),
    height: num(d.h) ?? (Number.isFinite(sh) ? sh : null),
    cta: row.cta ?? (typeof d.cta === "string" ? d.cta : null),
    body: row.body,
    transcript: row.transcript,
    libraryUrl: row.libraryUrl,
    pageUrl: typeof d.page_url === "string" ? d.page_url : null,
    strip: fileUrl(row.strip),
    video: fileUrl(row.video),
    score: row.score,
    scores,
    fitWhy: typeof j.fit_why === "string" ? j.fit_why : null,
    why: typeof j.why === "string" ? j.why : null,
    steal: typeof j.steal === "string" ? j.steal : null,
    verdict: row.verdict,
    service: typeof d.service === "string" ? d.service : null,
    job,
  };
}

/** The scout date the `days` counts are measured against (when a run didn't record one). */
export const SCOUT_DATE = "2026-11-23";

/** ISO date `n` days after `iso` (UTC). */
export function addDays(iso: string, n: number): string | null {
  const t = Date.parse(iso.slice(0, 10) + "T00:00:00Z");
  if (!Number.isFinite(t)) return null;
  return new Date(t + n * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Start, end and length of an ad's run, as of scouting. The end is `started + days` (the scout date),
 * never today. Missing pieces are filled from each other, with SCOUT_DATE as the last fallback.
 */
export function runSpan(started: string | null, days: number | null, scoutIso = SCOUT_DATE): { start: string | null; end: string; days: number | null } {
  const start = started ? addDays(started, 0) : null;
  if (start && days != null) return { start, end: addDays(start, days) ?? scoutIso, days };
  if (start) return { start, end: scoutIso, days: daysBetween(start, scoutIso) };
  if (days != null) return { start: addDays(scoutIso, -days), end: scoutIso, days };
  return { start: null, end: scoutIso, days: null };
}

/** "LEARN_MORE" → "Learn more". */
export function ctaLabel(cta: string | null | undefined): string | null {
  if (!cta) return null;
  const s = cta.replace(/_/g, " ").trim().toLowerCase();
  return s ? s[0].toUpperCase() + s.slice(1) : null;
}

export type ColumnKey = "days" | "score" | "versions" | "likes" | "started";

/** Sort for table columns, with direction. Missing values always go last; ties keep rank order. */
export function sortByColumn(ads: AdView[], key: ColumnKey, dir: "asc" | "desc" = "desc"): AdView[] {
  const val = (a: AdView): number | null => {
    if (key === "started") return a.started ? Date.parse(a.started.slice(0, 10) + "T00:00:00Z") || null : null;
    return key === "days" ? a.days : key === "score" ? a.score : key === "versions" ? a.versions : a.likes;
  };
  return [...ads].sort((a, b) => {
    const x = val(a), y = val(b);
    if (x == null || y == null) return x == null && y == null ? byRank(a, b) : x == null ? 1 : -1;
    return (dir === "desc" ? y - x : x - y) || byRank(a, b);
  });
}

/** "37300" → "37.3k". Same output on server and browser (Intl's compact notation differs between Node and Chrome). */
export function compactNum(n: number | null | undefined): string | null {
  if (n == null || !Number.isFinite(n)) return null;
  const a = Math.abs(n);
  const unit = a >= 1e9 ? ["b", 1e9] : a >= 1e6 ? ["m", 1e6] : a >= 1e3 ? ["k", 1e3] : null;
  if (!unit) return String(Math.round(n));
  const v = Math.round((n / (unit[1] as number)) * 10) / 10;
  return `${v}${unit[0]}`;
}
