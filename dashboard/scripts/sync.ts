/**
 * Push one exported job (rea video `python -m remaker export <job>` -> <job>/export/) into the dashboard:
 * uploads files to the private Blob store and upserts the rows. Run on the laptop:
 *   npm run sync -- "<REA_RUNS>/c-test-01/export"
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { put } from "@vercel/blob";
import { mediaOn, putFile } from "../src/lib/media";
import { and, eq, notInArray, sql } from "drizzle-orm";
import { getDb, schema } from "../src/db";
import type { Judge } from "../src/db/schema";

const TYPES: Record<string, string> = {
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml",
  ".webp": "image/webp", ".mp4": "video/mp4", ".json": "application/json",
};

type FileEntry = { key: string; local: string; bytes: number };

async function upload(dir: string, files: FileEntry[]) {
  for (const f of files) {
    const body = await readFile(path.join(dir, f.local));
    const type = TYPES[path.extname(f.key).toLowerCase()] ?? "application/octet-stream";
    if (mediaOn()) {
      await putFile(f.key, body, type);
      process.stdout.write(".");
      continue;
    }
    await put(f.key, body, {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: TYPES[path.extname(f.key).toLowerCase()] ?? "application/octet-stream",
    });
    process.stdout.write(".");
  }
  console.log(`\nuploaded ${files.length} files`);
}

type CampaignExport = {
  campaign: {
    slug: string; brand_id: string; niche: string | null; country: string; objective: string | null;
    ad_wanted: Record<string, string> | null; config: Record<string, unknown>; profile: Record<string, unknown> | null;
    stats: Record<string, unknown> | null;
  };
  scout_ads: {
    campaign: string; ad_id: string; list: string; rank: number; page: string | null; market: string | null;
    days: number | null; versions: number | null; live_ads: number | null; seconds: number | null; shape: string | null;
    cta: string | null; body: string | null; transcript: string | null; library_url: string | null;
    strip: string | null; video: string | null; judge: Judge | null; score: number | null;
    verdict: string | null; data: Record<string, unknown>;
  }[];
};

/** A scouted campaign (python -m remaker sync-campaign): the campaign row + one scout_ads row per watched ad. */
async function syncCampaign(data: CampaignExport) {
  const db = getDb();
  const c = data.campaign;
  // autoApproveUsd is the owner's setting in the dashboard: set on first insert only, never overwritten by a sync
  const row = {
    slug: c.slug, brandId: c.brand_id, niche: c.niche, country: c.country, objective: c.objective,
    adWanted: c.ad_wanted, config: c.config, profile: c.profile, stats: c.stats, updatedAt: new Date(),
  };
  await db.insert(schema.campaigns).values(row).onConflictDoUpdate({ target: schema.campaigns.slug, set: row });
  const ids: string[] = [];
  for (const a of data.scout_ads) {
    const r = {
      campaign: a.campaign, adId: a.ad_id, list: a.list, rank: a.rank, page: a.page, market: a.market, days: a.days,
      versions: a.versions, liveAds: a.live_ads, seconds: a.seconds, shape: a.shape, cta: a.cta, body: a.body,
      transcript: a.transcript, libraryUrl: a.library_url, strip: a.strip, video: a.video, judge: a.judge,
      score: a.score, verdict: a.verdict, data: a.data, updatedAt: new Date(),
    };
    await db.insert(schema.scoutAds).values(r)
      .onConflictDoUpdate({ target: [schema.scoutAds.campaign, schema.scoutAds.adId], set: r });
    ids.push(a.ad_id);
  }
  // ads a re-scout no longer lists stay (a job may point at them) but drop off the page
  const gone = ids.length
    ? await db.update(schema.scoutAds).set({ list: "dropped", updatedAt: new Date() })
        .where(and(eq(schema.scoutAds.campaign, c.slug), notInArray(schema.scoutAds.adId, ids))).returning()
    : [];
  console.log(`synced campaign ${c.slug}: ${ids.length} ads${gone.length ? `, ${gone.length} dropped` : ""}`);
}

async function main() {
  const dir = process.argv[2];
  if (!dir) throw new Error("usage: npm run sync -- <job>/export");
  const data = JSON.parse(await readFile(path.join(dir, "data.json"), "utf-8"));
  const db = getDb();

  await upload(dir, data.files as FileEntry[]);
  if (data.kind === "campaign") return syncCampaign(data as CampaignExport);

  const ad = data.source_ad;
  const adRow = {
    id: ad.id, url: ad.url, youtubeId: ad.youtube_id, brand: ad.brand, niche: ad.niche, duration: ad.duration,
    shotCount: ad.shot_count, verdict: ad.verdict, mix: ad.mix, tempoBpm: ad.tempo_bpm, storySummary: ad.story_summary,
    hook: ad.hook, highlights: ad.highlights, cast: ad.cast, script: ad.script, storyboard: ad.storyboard, video: ad.video ?? null,
    reviewedBy: ad.reviewed_by, updatedAt: new Date(),
  };
  await db.insert(schema.sourceAds).values(adRow).onConflictDoUpdate({ target: schema.sourceAds.id, set: adRow });

  for (const s of data.shots) {
    const row = {
      adId: s.ad_id, shotId: s.shot_id, idx: s.idx, start: s.start, end: s.end, label: s.label, labelText: s.label_text,
      confidence: s.confidence, toolLabel: s.tool_label, decidedBy: s.decided_by, description: s.description,
      evidence: s.evidence, role: s.role, point: s.point, camera: s.camera, light: s.light, said: s.said,
      frameFirst: s.frame_first, frameLast: s.frame_last, sheet: s.sheet,
    };
    await db.insert(schema.shots).values(row)
      .onConflictDoUpdate({ target: [schema.shots.adId, schema.shots.shotId], set: row });
  }

  if (data.brand) {
    const b = data.brand;
    const row = { id: b.id, name: b.name, demo: b.demo, niche: b.niche, country: b.country, kit: b.kit, logo: b.logo, updatedAt: new Date() };
    await db.insert(schema.brands).values(row).onConflictDoUpdate({ target: schema.brands.id, set: row });
  }

  if (data.generation) {
    const g = data.generation;
    const row = {
      id: g.id, brandId: g.brand_id, adId: g.ad_id, status: g.status, steps: g.steps, script: g.script,
      captions: g.captions, plan: g.plan, description: g.description, finalVideo: g.final_video, clips: g.clips,
      frames: g.frames, models: g.models, calls: g.calls, updatedAt: new Date(),
    };
    await db.insert(schema.generations).values(row).onConflictDoUpdate({ target: schema.generations.id, set: row });
  }

  const [{ n }] = (await db.execute(sql`select count(*)::int as n from generations`)).rows as { n: number }[];
  console.log(`synced ${data.job}: ad ${ad.id} (${data.shots.length} shots)${data.brand ? `, brand ${data.brand.id}` : ""}` +
    `${data.generation ? `, generation ${data.generation.id} [${data.generation.status}]` : ""}. generations in db: ${n}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
