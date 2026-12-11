"use server";

import { and, eq, inArray, lt, or, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { getDb, schema } from "@/db";
import { requireAuth } from "@/lib/guard";
import { baseSlug, buildScoutConfig, firstProductId, parseScoutForm, slugCandidate } from "@/lib/scout";

/** Jobs that already hold an ad: a second click doesn't start a second run. */
const ACTIVE = ["queued", "running", "approved", "needs_approval"];
/** A run that hasn't written progress for this long died (Modal stops a run at 90 min): Retry is allowed. */
const STALL_MINUTES = 100;

/** Hand a job to the worker. Without MODAL_TRIGGER_URL the job waits; the laptop can run it with `python -m remaker job <id>`. */
async function trigger(jobId: number) {
  const url = process.env.MODAL_TRIGGER_URL;
  const token = process.env.MODAL_TRIGGER_TOKEN;
  const db = getDb();
  if (!url || !token) {
    await db.update(schema.jobs)
      .set({ step: `waiting: the cloud worker isn't connected yet (laptop: python -m remaker job ${jobId})`, updatedAt: new Date() })
      .where(eq(schema.jobs.id, jobId));
    return;
  }
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ job_id: jobId }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`worker said ${res.status}: ${(await res.text()).slice(0, 200)}`);
    await db.update(schema.jobs).set({ step: "starting the cloud worker", updatedAt: new Date() }).where(eq(schema.jobs.id, jobId));
  } catch (e) {
    await db.update(schema.jobs)
      .set({ status: "failed", error: `couldn't start the worker: ${e instanceof Error ? e.message : String(e)}`, updatedAt: new Date() })
      .where(eq(schema.jobs.id, jobId));
  }
}

/** Hand a queued scout to the cloud worker. Without MODAL_TRIGGER_URL it waits for the laptop runner (`python -m remaker runner`). */
async function triggerScout(slug: string) {
  const url = process.env.MODAL_TRIGGER_URL;
  const token = process.env.MODAL_TRIGGER_TOKEN;
  if (!url || !token) return;
  const db = getDb();
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ scout: slug }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`worker said ${res.status}: ${(await res.text()).slice(0, 200)}`);
    await db.update(schema.campaigns).set({ scoutStep: "starting the cloud worker", updatedAt: new Date() })
      .where(and(eq(schema.campaigns.slug, slug), eq(schema.campaigns.scoutStatus, "queued")));
  } catch (e) {
    // Leave it queued: the laptop runner can still pick it up. Say why on the page.
    await db.update(schema.campaigns)
      .set({ scoutStep: `couldn't start the cloud worker (${e instanceof Error ? e.message : String(e)}); waiting for the laptop runner`, updatedAt: new Date() })
      .where(and(eq(schema.campaigns.slug, slug), eq(schema.campaigns.scoutStatus, "queued")));
  }
}

export async function makeAd(campaign: string, adId: string) {
  await requireAuth();
  const db = getDb();
  const [ad] = await db.select({ adId: schema.scoutAds.adId }).from(schema.scoutAds)
    .where(and(eq(schema.scoutAds.campaign, campaign), eq(schema.scoutAds.adId, adId)));
  if (!ad) throw new Error("That ad isn't in this campaign");
  const [busy] = await db.select({ id: schema.jobs.id }).from(schema.jobs)
    .where(and(eq(schema.jobs.campaign, campaign), eq(schema.jobs.adId, adId), inArray(schema.jobs.status, ACTIVE)));
  if (busy) return refresh();
  const [job] = await db.insert(schema.jobs).values({ campaign, adId, status: "queued", step: "queued" }).returning({ id: schema.jobs.id });
  await trigger(job.id);
  refresh();
}

/**
 * "Move to Ad Wizard": queue the free shot-by-shot breakdown (+ rewrite and plan) for one scouted ad. An ad that is
 * already in the wizard (any job that hasn't failed) isn't queued twice.
 */
export async function moveToWizard(campaign: string, adId: string) {
  await requireAuth();
  const db = getDb();
  const [ad] = await db.select({ adId: schema.scoutAds.adId }).from(schema.scoutAds)
    .where(and(eq(schema.scoutAds.campaign, campaign), eq(schema.scoutAds.adId, adId)));
  if (!ad) throw new Error("That ad isn't in this campaign");
  const [have] = await db.select({ id: schema.jobs.id }).from(schema.jobs)
    .where(and(eq(schema.jobs.campaign, campaign), eq(schema.jobs.adId, adId), sql`${schema.jobs.status} <> 'failed'`));
  if (have) return refresh();
  const [job] = await db.insert(schema.jobs)
    .values({ campaign, adId, mode: "breakdown", status: "queued", step: "waiting to break down" })
    .returning({ id: schema.jobs.id });
  await trigger(job.id);
  refresh();
}

/** "Make the video" in the Ad Wizard: the same row goes on to the full make (free steps it already did are skipped). */
export async function makeVideo(jobId: number) {
  await requireAuth();
  const [job] = await getDb().update(schema.jobs)
    .set({ mode: "make", status: "queued", step: "queued to make the video", error: null, updatedAt: new Date() })
    .where(and(eq(schema.jobs.id, jobId), eq(schema.jobs.status, "ready"))).returning({ id: schema.jobs.id });
  if (job) await trigger(job.id);
  refresh();
}

export async function approveJob(jobId: number) {
  await requireAuth();
  const [job] = await getDb().update(schema.jobs).set({ status: "approved", step: "approved: starting", updatedAt: new Date() })
    .where(and(eq(schema.jobs.id, jobId), eq(schema.jobs.status, "needs_approval"))).returning({ id: schema.jobs.id });
  if (job) await trigger(job.id);
  refresh();
}

export async function retryJob(jobId: number) {
  await requireAuth();
  const stalled = and(eq(schema.jobs.status, "running"), lt(schema.jobs.updatedAt, sql`now() - make_interval(mins => ${STALL_MINUTES})`));
  const [job] = await getDb().update(schema.jobs).set({ status: "queued", step: "retrying", error: null, updatedAt: new Date() })
    .where(and(eq(schema.jobs.id, jobId), or(eq(schema.jobs.status, "failed"), stalled))).returning({ id: schema.jobs.id });
  if (job) await trigger(job.id);
  refresh();
}

export async function setAutoApprove(slug: string, formData: FormData) {
  await requireAuth();
  const v = Number(formData.get("usd"));
  if (!Number.isFinite(v) || v < 0 || v > 50) throw new Error("Enter a dollar amount between 0 and 50");
  await getDb().update(schema.campaigns).set({ autoApproveUsd: Math.round(v * 100) / 100 }).where(eq(schema.campaigns.slug, slug));
  refresh();
}

/**
 * "New campaign": save a campaign the scout runner picks up (laptop: python -m remaker scout-runner, until the cloud worker is deployed).
 * Returns { error } for a bad form so the page can show it; on success it redirects to the campaign page.
 */
export async function createScout(formData: FormData): Promise<{ error: string } | void> {
  await requireAuth();
  const parsed = parseScoutForm(formData);
  if ("error" in parsed) return parsed;
  const v = parsed.value;
  const db = getDb();
  const [brand] = await db.select({ id: schema.brands.id, kit: schema.brands.kit }).from(schema.brands).where(eq(schema.brands.id, v.brand));
  if (!brand) return { error: "That brand kit doesn't exist any more. Reload the page and pick another." };
  const product = firstProductId(brand.kit);

  const base = baseSlug(v.niche, v.city, v.country);
  let slug: string | null = null;
  for (let n = 1; n <= 50 && !slug; n++) {
    const candidate = slugCandidate(base, n);
    const [row] = await db.insert(schema.campaigns).values({
      slug: candidate, brandId: v.brand, niche: v.niche, country: v.country, objective: "leads",
      adWanted: v.adWanted, config: buildScoutConfig(candidate, v, product), autoApproveUsd: v.autoApproveUsd,
      scoutStatus: "queued", scoutStep: "waiting for the scout runner",
      scoutLog: [{ t: new Date().toISOString(), step: "queued from the dashboard" }],
    }).onConflictDoNothing().returning({ slug: schema.campaigns.slug });
    if (row) slug = row.slug;
  }
  if (!slug) return { error: "Couldn't find a free name for this campaign. Change the niche or city and try again." };
  await triggerScout(slug);
  redirect(`/campaigns/${slug}`);
}

/** Put a failed scout back in the queue for the scout runner. */
export async function retryScout(slug: string) {
  await requireAuth();
  await getDb().update(schema.campaigns)
    .set({
      scoutStatus: "queued", scoutStep: "waiting for the scout runner", scoutError: null,
      scoutLog: sql`${schema.campaigns.scoutLog} || ${JSON.stringify([{ t: new Date().toISOString(), step: "retry queued from the dashboard" }])}::jsonb`,
      updatedAt: new Date(),
    })
    .where(and(eq(schema.campaigns.slug, slug), eq(schema.campaigns.scoutStatus, "failed")));
  await triggerScout(slug);
  refresh();
}
