import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, desc, eq, getTableColumns, sql } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { Loading } from "@/components/ui";
import { JobPoller, SubmitButton } from "@/components/client";
import { fileUrl } from "@/lib/labels";
import { summarize, toAdView, type JobView } from "@/lib/adStats";
import { dateLabel } from "@/lib/chartMath";
import { LABEL } from "./_components/charts/ui";
import { setAutoApprove } from "../actions";
import { KpiStrip } from "./_components/KpiStrip";
import { InsightCharts } from "./_components/InsightCharts";
import { AdExplorer } from "./_components/AdExplorer";
import { ScoutPanel } from "./ScoutPanel";

/** Scout states that get the status panel at the top of the page. */
const SCOUT_LIVE = new Set(["queued", "running", "failed"]);

/** Poll while any job is moving: queued/running breakdowns (Move to Ad Wizard) and makes, or an approved make. */
const ACTIVE = new Set(["queued", "running", "approved"]);
/** Secondary header button: 36px ghost pill. "New campaign" is the only lime button. */
const GHOST = "inline-flex h-9 items-center rounded-full border border-[var(--line)] bg-white px-4 text-[14px] font-medium text-[var(--ink)] transition-colors hover:border-[rgba(12,12,13,.2)]";
/** "ad_angle" → "Ad angle". */
const sentence = (k: string) => {
  const s = k.replace(/_/g, " ").trim().toLowerCase();
  return s ? s[0].toUpperCase() + s.slice(1) : k;
};

/** Same as STALL_MINUTES in actions.ts: a running job silent this long has died (Modal stops a run at 90 min). */
const STALLED = sql<boolean>`(${schema.jobs.status} = 'running' and ${schema.jobs.updatedAt} < now() - interval '100 minutes')`;

async function Content({ params }: { params: PageProps<"/campaigns/[slug]">["params"] }) {
  const { slug } = await params;
  const db = getDb();
  const [[c], rows, jobs] = await Promise.all([
    db.select().from(schema.campaigns).where(eq(schema.campaigns.slug, slug)),
    db.select().from(schema.scoutAds).where(eq(schema.scoutAds.campaign, slug)).orderBy(asc(schema.scoutAds.rank)),
    db.select({ ...getTableColumns(schema.jobs), stalled: STALLED }).from(schema.jobs)
      .where(eq(schema.jobs.campaign, slug)).orderBy(desc(schema.jobs.id)),
  ]);
  if (!c) notFound();
  const [brand] = c.brandId ? await db.select().from(schema.brands).where(eq(schema.brands.id, c.brandId)) : [];

  const latest = new Map<string, JobView>();
  for (const j of jobs) {
    if (latest.has(j.adId)) continue;
    latest.set(j.adId, {
      id: j.id, mode: j.mode, status: j.status, step: j.step, error: j.error, priceUsd: j.priceUsd,
      generationId: j.generationId, logCount: j.log.length, stalled: j.stalled,
    });
  }
  const scouting = c.scoutStatus === "queued" || c.scoutStatus === "running";
  const polling = scouting || [...latest.values()].some((j) => ACTIVE.has(j.status) && !j.stalled);
  const ads = rows
    .filter((r) => r.list !== "dropped")
    .map((r) => toAdView(r, fileUrl, latest.get(r.adId) ?? null, c.country));
  const summary = summarize(ads, c.stats);
  const dated = ads.filter((a) => a.days != null).length;
  const wanted = Object.fromEntries(
    Object.entries((c.adWanted ?? {}) as Record<string, unknown>).filter(([, v]) => typeof v === "string" && v.trim()),
  ) as Record<string, string>;
  const showPanel = SCOUT_LIVE.has(c.scoutStatus ?? "") || !ads.length;

  return (
    <>
      {polling && <JobPoller />}

      <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <nav aria-label="Breadcrumb" className="mb-2 flex flex-wrap items-center gap-x-1.5 text-[13px] leading-[18px] text-[var(--muted)]">
            <Link href="/campaigns" className="hover:text-[var(--ink)]">Campaigns</Link>
            <span aria-hidden>/</span>
            <span>Meta Ad Library</span>
            {summary.scoutedAt && <span title={summary.scoutedAt}>· scouted {dateLabel(summary.scoutedAt)}</span>}
          </nav>
          <h1 className="text-[32px] font-semibold leading-[38px] tracking-[-0.025em] text-[var(--ink)] first-letter:uppercase">
            {c.niche ?? c.slug}
          </h1>
          <p className="mt-1.5 text-[13px] leading-[18px] text-[var(--muted)]">
            Ads people are running for the ad <span className="font-medium text-[var(--ink)]">{brand?.name ?? c.brandId}</span> wants
            {summary.markets.length ? <> · {summary.markets.join(", ")}</> : null}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/campaigns/new" className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-[14px] font-medium text-[var(--accent-ink)] hover:brightness-95">
            <span aria-hidden>+</span> New campaign
          </Link>
          {brand && (
            <Link href={`/brands/${brand.id}`} className={GHOST}>
              Brand kit
            </Link>
          )}
          <details className="relative">
            <summary className={`${GHOST} cursor-pointer list-none tabular-nums`}>
              Auto-approve ${c.autoApproveUsd.toFixed(2)}
            </summary>
            <form action={setAutoApprove.bind(null, c.slug)}
              className="absolute right-0 z-20 mt-2 w-72 rounded-[var(--panel-radius,14px)] border border-[var(--line)] bg-white p-4 text-[14px] shadow-[var(--shadow)]">
              <label className="flex flex-col gap-2">
                <span className="text-[var(--muted)]">Make without asking when the AI shots cost up to</span>
                <span className="flex items-center gap-1">$
                  <input name="usd" type="number" min={0} max={50} step={0.5} defaultValue={c.autoApproveUsd}
                    className="h-9 w-24 rounded-[10px] border border-[var(--line)] px-2 tabular-nums focus:outline-none focus:ring-2 focus:ring-[var(--ink)]" />
                  <span className="ml-auto"><SubmitButton tone="plain">Save</SubmitButton></span>
                </span>
              </label>
              <p className="mt-3 text-[13px] leading-[18px] text-[var(--muted)]">Breakdown, script, captions and the price check are always free. The Higgsfield cap still applies.</p>
            </form>
          </details>
        </div>
      </header>

      {showPanel && (
        <div className="mb-6">
          <ScoutPanel slug={c.slug} status={c.scoutStatus} step={c.scoutStep} error={c.scoutError} log={c.scoutLog ?? []} />
        </div>
      )}

      {!!ads.length && <KpiStrip summary={summary} dated={dated} />}

      {!!Object.keys(wanted).length && (
        <section aria-labelledby="brief-title" className="mt-6">
          <h2 id="brief-title" className="text-[14px] font-semibold leading-5">Brief</h2>
          <dl className="mt-2 grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
            {Object.entries(wanted).map(([k, v]) => (
              <div key={k} className="min-w-0 border-t border-[var(--rule,#ecebe6)] py-3">
                <dt className={LABEL}>{sentence(k)}</dt>
                <dd title={v} className="mt-1 line-clamp-2 text-[14px] leading-[22px] text-[var(--ink)]">{v}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {!!ads.length && (
        <>
          <div className="mt-6">
            <InsightCharts ads={ads} />
          </div>

          <div className="mt-12">
            <AdExplorer ads={ads} slug={c.slug} />
          </div>
        </>
      )}
    </>
  );
}

export default function CampaignPage(props: PageProps<"/campaigns/[slug]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={props.params} />
    </Suspense>
  );
}
