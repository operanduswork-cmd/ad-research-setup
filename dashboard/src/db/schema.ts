import { boolean, integer, jsonb, pgTable, primaryKey, real, serial, text, timestamp } from "drizzle-orm/pg-core";

/** A company's brand kit: stored once, the reference for every generation. */
export const brands = pgTable("brands", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  demo: boolean("demo").notNull().default(false),
  niche: text("niche"),
  country: text("country"),
  kit: jsonb("kit").$type<Record<string, unknown>>().notNull().default({}),
  logo: text("logo"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Files in a brand kit: logo, product photos, footage, people (with consent). */
export const brandAssets = pgTable("brand_assets", {
  id: serial("id").primaryKey(),
  brandId: text("brand_id").notNull(),
  kind: text("kind").notNull(),
  key: text("key").notNull(),
  filename: text("filename").notNull(),
  consent: boolean("consent"),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** A reverse-engineered reference ad. */
export const sourceAds = pgTable("source_ads", {
  id: text("id").primaryKey(),
  url: text("url"),
  youtubeId: text("youtube_id"),
  brand: text("brand"),
  niche: text("niche"),
  duration: real("duration"),
  shotCount: integer("shot_count"),
  verdict: text("verdict"),
  mix: jsonb("mix").$type<{ label: string; seconds: number; ratio: number }[]>(),
  tempoBpm: real("tempo_bpm"),
  storySummary: text("story_summary"),
  hook: text("hook"),
  highlights: jsonb("highlights").$type<string[]>(),
  cast: jsonb("cast").$type<Record<string, unknown>>(),
  script: jsonb("script").$type<{ start: number; end: number; text: string }[]>(),
  storyboard: text("storyboard"),
  /** The source video in Blob (Meta ads have no YouTube embed). */
  video: text("video"),
  reviewedBy: text("reviewed_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const shots = pgTable(
  "shots",
  {
    adId: text("ad_id").notNull(),
    shotId: text("shot_id").notNull(),
    idx: integer("idx").notNull(),
    start: real("start").notNull(),
    end: real("end").notNull(),
    label: text("label").notNull(),
    labelText: text("label_text"),
    confidence: real("confidence"),
    toolLabel: text("tool_label"),
    decidedBy: text("decided_by"),
    description: text("description"),
    evidence: jsonb("evidence").$type<string[]>(),
    role: text("role"),
    point: text("point"),
    camera: text("camera"),
    light: text("light"),
    said: text("said"),
    frameFirst: text("frame_first"),
    frameLast: text("frame_last"),
    sheet: text("sheet"),
  },
  (t) => [primaryKey({ columns: [t.adId, t.shotId] })],
);

/** One video we make: brand x source ad, with every step's output. */
export const generations = pgTable("generations", {
  id: text("id").primaryKey(),
  brandId: text("brand_id"),
  adId: text("ad_id"),
  status: text("status").notNull(),
  steps: jsonb("steps").$type<Record<string, string>>(),
  script: jsonb("script").$type<{ start: number; end: number; source: string; text: string }[]>(),
  captions: jsonb("captions").$type<{ t0: number; t1: number; kind: string; source: string; text: string | null; skip: boolean }[]>(),
  plan: jsonb("plan").$type<Record<string, unknown> | null>(),
  description: text("description"),
  finalVideo: text("final_video"),
  clips: jsonb("clips").$type<string[]>(),
  frames: jsonb("frames").$type<string[]>(),
  models: jsonb("models").$type<string[]>(),
  calls: jsonb("calls").$type<Record<string, unknown>[]>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** A scouting campaign: the ad the client wants, what the scout found, and the spend rule for the "Make this ad" button. */
export const campaigns = pgTable("campaigns", {
  slug: text("slug").primaryKey(),
  brandId: text("brand_id"),
  niche: text("niche"),
  country: text("country"),
  objective: text("objective"),
  adWanted: jsonb("ad_wanted").$type<Record<string, string> | null>(),
  config: jsonb("config").$type<Record<string, unknown>>().notNull().default({}),
  profile: jsonb("profile").$type<Record<string, unknown> | null>(),
  stats: jsonb("stats").$type<Record<string, unknown> | null>(),
  /** Jobs priced at or under this run without asking; over it the card asks "Approve $X". */
  autoApproveUsd: real("auto_approve_usd").notNull().default(2),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  /** A scout started from the dashboard: null (synced from the laptop) | queued | running | done | failed. */
  scoutStatus: text("scout_status"),
  scoutStep: text("scout_step"),
  scoutError: text("scout_error"),
  scoutLog: jsonb("scout_log").$type<{ t: string; step: string }[]>().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
});

export type Judge = {
  relevance?: number; hook?: number; offer?: number; cta?: number; production?: number; mute?: number;
  honesty_risk?: number; fit?: number; fit_why?: string; asset?: string; steal?: string; why?: string;
};

/** One Meta Ad Library ad the scout watched, with its list (remake / steal_hook / steal_look / skipped / dropped). */
export const scoutAds = pgTable(
  "scout_ads",
  {
    campaign: text("campaign").notNull(),
    adId: text("ad_id").notNull(),
    list: text("list").notNull(),
    rank: integer("rank").notNull(),
    page: text("page"),
    market: text("market"),
    days: integer("days"),
    versions: integer("versions"),
    liveAds: integer("live_ads"),
    seconds: real("seconds"),
    shape: text("shape"),
    cta: text("cta"),
    body: text("body"),
    transcript: text("transcript"),
    libraryUrl: text("library_url"),
    strip: text("strip"),
    video: text("video"),
    judge: jsonb("judge").$type<Judge | null>(),
    score: real("score"),
    verdict: text("verdict"),
    /** The full ranked item; the worker remakes from this. */
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.campaign, t.adId] })],
);

/**
 * One ad in the Ad Wizard. "Move to Ad Wizard" inserts mode "breakdown": queued -> running -> ready (shot breakdown,
 * rewrite and plan done, free) | failed. "Make the video" switches the same row to mode "make": queued -> running ->
 * needs_approval | done | failed; approved re-runs after "Approve".
 */
export const jobs = pgTable("jobs", {
  id: serial("id").primaryKey(),
  campaign: text("campaign").notNull(),
  adId: text("ad_id").notNull(),
  /** "breakdown" (free: reverse-engineer, rewrite, plan) or "make" (the full video, paid AI shots behind the gate). */
  mode: text("mode").notNull().default("make"),
  status: text("status").notNull().default("queued"),
  step: text("step"),
  log: jsonb("log").$type<{ t: string; step: string }[]>().notNull().default([]),
  priceUsd: real("price_usd"),
  generationId: text("generation_id"),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
