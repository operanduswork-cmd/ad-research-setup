import { Suspense } from "react";
import Link from "next/link";
import { and, asc, desc, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { JobPoller } from "@/components/client";
import { Loading } from "@/components/ui";
import { fileUrl } from "@/lib/labels";
import { shapeOf, type Shape } from "@/lib/adStats";
import { filterKey, isActive, mixFromShots, statusLabel, statusTone, utcDay, wizardState } from "@/lib/wizard";
import { WizardList, type WizardCardData } from "./_components/WizardList";
import { GHOST, PANEL, PRIMARY } from "./_components/bits";

/** Same as STALL_MINUTES in campaigns/actions.ts: a running job silent this long has died; Retry is allowed. */
const STALLED = sql<boolean>`(${schema.jobs.status} = 'running' and ${schema.jobs.updatedAt} < now() - interval '100 minutes')`;

const ASPECT: Record<Shape, string> = { vertical: "aspect-[9/16]", square: "aspect-square", landscape: "aspect-video" };

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

async function Wizard() {
  const db = getDb();
  const jobs = await db
    .select({
      id: schema.jobs.id, campaign: schema.jobs.campaign, adId: schema.jobs.adId, mode: schema.jobs.mode,
      status: schema.jobs.status, step: schema.jobs.step, priceUsd: schema.jobs.priceUsd,
      generationId: schema.jobs.generationId, createdAt: schema.jobs.createdAt, stalled: STALLED,
    })
    .from(schema.jobs)
    .orderBy(desc(schema.jobs.createdAt), desc(schema.jobs.id));

  if (!jobs.length) {
    return (
      <div className={`${PANEL} flex flex-col items-start gap-4 px-6 py-10`}>
        <div>
          <h2 className="text-base font-semibold text-[var(--ink)]">Nothing here yet</h2>
          <p className="mt-1 max-w-md text-sm leading-[22px] text-[var(--muted)]">
            Open a campaign and click <b className="font-medium text-[var(--ink)]">Move to Ad Wizard</b> on ads you like.
          </p>
        </div>
        <Link href="/campaigns" className={PRIMARY}>
          Open campaigns <span aria-hidden>→</span>
        </Link>
      </div>
    );
  }

  const campaignSlugs = [...new Set(jobs.map((j) => j.campaign))];
  const adIds = [...new Set(jobs.map((j) => j.adId))];
  const genIds = [...new Set(jobs.map((j) => j.generationId).filter((g): g is string => !!g))];

  const [scouts, campaigns, gens] = await Promise.all([
    // Only the fields a card needs (scout_ads.data is a big blob).
    db.select({
      campaign: schema.scoutAds.campaign, adId: schema.scoutAds.adId, page: schema.scoutAds.page, strip: schema.scoutAds.strip,
      video: schema.scoutAds.video, shape: schema.scoutAds.shape,
      w: sql<unknown>`${schema.scoutAds.data}->'w'`, h: sql<unknown>`${schema.scoutAds.data}->'h'`,
    }).from(schema.scoutAds)
      .where(and(inArray(schema.scoutAds.campaign, campaignSlugs), inArray(schema.scoutAds.adId, adIds))),
    db.select({ slug: schema.campaigns.slug, niche: schema.campaigns.niche, brandId: schema.campaigns.brandId })
      .from(schema.campaigns).where(inArray(schema.campaigns.slug, campaignSlugs)),
    genIds.length
      ? db.select({ id: schema.generations.id, adId: schema.generations.adId, finalVideo: schema.generations.finalVideo, frames: schema.generations.frames, brandId: schema.generations.brandId })
        .from(schema.generations).where(inArray(schema.generations.id, genIds))
      : Promise.resolve([]),
  ]);

  const sourceIds = [...new Set(gens.map((g) => g.adId).filter((a): a is string => !!a))];
  const brandIds = [...new Set([...campaigns.map((c) => c.brandId), ...gens.map((g) => g.brandId)].filter((b): b is string => !!b))];
  const [sources, shots, brands] = await Promise.all([
    sourceIds.length
      ? db.select({ id: schema.sourceAds.id, shotCount: schema.sourceAds.shotCount, mix: schema.sourceAds.mix, duration: schema.sourceAds.duration })
        .from(schema.sourceAds).where(inArray(schema.sourceAds.id, sourceIds))
      : Promise.resolve([]),
    sourceIds.length
      ? db.select({ adId: schema.shots.adId, idx: schema.shots.idx, start: schema.shots.start, end: schema.shots.end, label: schema.shots.label, frameFirst: schema.shots.frameFirst })
        .from(schema.shots).where(inArray(schema.shots.adId, sourceIds)).orderBy(asc(schema.shots.adId), asc(schema.shots.idx))
      : Promise.resolve([]),
    brandIds.length
      ? db.select({ id: schema.brands.id, name: schema.brands.name }).from(schema.brands).where(inArray(schema.brands.id, brandIds))
      : Promise.resolve([]),
  ]);

  const scoutBy = new Map(scouts.map((s) => [`${s.campaign}\u0000${s.adId}`, s]));
  const campaignBy = new Map(campaigns.map((c) => [c.slug, c]));
  const genBy = new Map(gens.map((g) => [g.id, g]));
  const sourceBy = new Map(sources.map((s) => [s.id, s]));
  const brandName = new Map(brands.map((b) => [b.id, b.name]));
  const shotsBy = new Map<string, typeof shots>();
  for (const s of shots) {
    const list = shotsBy.get(s.adId) ?? [];
    list.push(s);
    shotsBy.set(s.adId, list);
  }

  const cards: WizardCardData[] = jobs.map((j) => {
    const scout = scoutBy.get(`${j.campaign}\u0000${j.adId}`);
    const camp = campaignBy.get(j.campaign);
    const gen = j.generationId ? genBy.get(j.generationId) : undefined;
    const src = gen?.adId ? sourceBy.get(gen.adId) : undefined;
    const ss = gen?.adId ? shotsBy.get(gen.adId) ?? [] : [];
    const [sw, sh] = (scout?.shape ?? "").split("x").map(Number);
    const shape = shapeOf(num(scout?.w) ?? (Number.isFinite(sw) ? sw : null), num(scout?.h) ?? (Number.isFinite(sh) ? sh : null));
    const shotCount = src?.shotCount ?? (ss.length ? ss.length : null);
    const brandId = gen?.brandId ?? camp?.brandId ?? null;
    return {
      id: j.id,
      filter: filterKey(wizardState(j)),
      statusText: statusLabel(j),
      tone: statusTone(j),
      active: isActive(j),
      page: scout?.page ?? `Ad ${j.adId}`,
      campaign: j.campaign,
      campaignName: camp?.niche ?? j.campaign,
      brand: brandId ? brandName.get(brandId) ?? brandId : null,
      strip: fileUrl(scout?.strip),
      video: fileUrl(scout?.video),
      // Done: the finished video's first generated frame; broken down: the first shot's frame; else the scout strip.
      firstFrame: (j.status === "done" ? fileUrl(gen?.frames?.[0]) : null) ?? fileUrl(ss.find((s) => s.frameFirst)?.frameFirst),
      finalVideo: j.status === "done" ? fileUrl(gen?.finalVideo) : null,
      aspect: ASPECT[shape],
      shotCount,
      duration: src?.duration ?? (ss.length ? Math.max(...ss.map((s) => s.end)) : null),
      mix: [...(src?.mix?.length ? src.mix : mixFromShots(ss))].sort((a, b) => b.ratio - a.ratio).map((m) => ({ label: m.label, ratio: m.ratio })),
      step: j.step,
      created: utcDay(j.createdAt),
    };
  });

  return (
    <>
      {jobs.some(isActive) && <JobPoller />}
      <WizardList cards={cards} />
    </>
  );
}

export default function WizardPage() {
  return (
    <>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[32px] font-semibold leading-[38px] tracking-[-0.025em] text-[var(--ink)]">Ad Wizard</h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-[22px] text-[var(--muted)]">
            Ads you moved here from a campaign. Each one is broken down shot by shot for free; then make your version of it.
          </p>
        </div>
        <Link href="/campaigns" className={GHOST}>Find more ads</Link>
      </header>
      <Suspense fallback={<Loading />}>
        <Wizard />
      </Suspense>
    </>
  );
}
