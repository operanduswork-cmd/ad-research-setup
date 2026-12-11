import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, eq, getTableColumns, sql } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { CopyButton, JobPoller } from "@/components/client";
import { Loading } from "@/components/ui";
import { fileUrl, label } from "@/lib/labels";
import {
  clock, isActive, isWaitingForRunner, mixFromShots, mmss, OWNER_PREFIX, postParts, readPlan, shotTimeline, statusLabel,
  statusTone, timelineLegend, timeTicks, utc, utcDay, utcTime, wizardState, type Cue, type ScriptLine,
} from "@/lib/wizard";
import { DIVIDE, Dot, GHOST, INSET, LABEL, LabelChip, MixBar, Panel, RULE, Section, StatusPill } from "../_components/bits";
import { WizardActions } from "../_components/WizardActions";

/** Same as STALL_MINUTES in campaigns/actions.ts: a running job silent this long has died; Retry is allowed. */
const STALLED = sql<boolean>`(${schema.jobs.status} = 'running' and ${schema.jobs.updatedAt} < now() - interval '100 minutes')`;

const MAX_SERIAL = 2147483647;

type Shot = typeof schema.shots.$inferSelect;
type SourceAd = typeof schema.sourceAds.$inferSelect;
type Generation = typeof schema.generations.$inferSelect;

const isImage = (key: string) => /\.(jpe?g|png|webp|gif|avif)$/i.test(key);
const pad2 = (n: number) => String(n).padStart(2, "0");

/** The live step and the job log, while a breakdown or make is queued / running. */
function Progress({ job, state }: { job: typeof schema.jobs.$inferSelect; state: string }) {
  const log = job.log ?? [];
  return (
    <Panel className="mb-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-base font-semibold text-[var(--ink)]">
          {state === "breaking_down" ? "Breaking the ad down shot by shot" : "Making your video"}
        </h2>
        <span className="flex items-center gap-2 text-[13px] text-[var(--muted)]">
          <Dot color="var(--accent)" live size={8} />
          Now: <span className="text-[var(--ink)]">{job.step ?? job.status}</span>
        </span>
      </div>
      {isWaitingForRunner(job) && (
        <p className={`mt-4 rounded-[10px] border border-[var(--line)] px-4 py-3 text-sm ${INSET}`}>
          Waiting for the laptop runner: <code className="font-mono text-[12px]">python -m remaker runner</code>
        </p>
      )}
      {log.length > 0 && (
        <ol className={`mt-4 border-t ${RULE} ${DIVIDE}`}>
          {log.map((e, i) => {
            const last = i === log.length - 1;
            return (
              <li key={i} className="grid grid-cols-[72px_12px_1fr] items-center gap-2 py-2 text-sm">
                <span className="font-mono text-[12px] tabular-nums text-[var(--muted)]">{utcTime(e.t)}</span>
                <span className="flex justify-center">{last && <Dot color="var(--accent)" live />}</span>
                <span className={last ? "font-medium text-[var(--ink)]" : "text-[var(--muted)]"}>{e.step}</span>
              </li>
            );
          })}
        </ol>
      )}
    </Panel>
  );
}

function OriginalVideo({ ad, fallbackVideo }: { ad: SourceAd | null; fallbackVideo: string | null }) {
  if (ad?.youtubeId) {
    return (
      <div className="aspect-video overflow-hidden rounded-[10px] bg-black">
        <iframe className="h-full w-full" src={`https://www.youtube-nocookie.com/embed/${ad.youtubeId}`} title="Original ad"
          allow="encrypted-media; picture-in-picture" allowFullScreen />
      </div>
    );
  }
  const src = fileUrl(ad?.video) ?? fallbackVideo;
  if (!src) {
    return <div className={`flex aspect-[9/16] max-h-[70vh] items-center justify-center rounded-[10px] text-sm text-[var(--muted)] ${INSET}`}>No video saved</div>;
  }
  return <video controls preload="metadata" playsInline className="mx-auto max-h-[72vh] w-full rounded-[10px] bg-black object-contain" src={src} />;
}

/** Horizontal strip of shots, width by time, coloured by how each shot was made. */
function Timeline({ shots, duration }: { shots: Shot[]; duration: number | null }) {
  const { total, segments } = shotTimeline(shots, duration);
  if (!segments.length) return null;
  const legend = timelineLegend(segments);
  const ticks = timeTicks(total);
  return (
    <Panel title="Timeline" meta={<>{segments.length} shots · {mmss(total)}</>}>
      <div className="relative h-10 overflow-hidden rounded-[6px]">
        {segments.map((s, i) => (
          <a
            key={s.shotId}
            href={`#shot-${s.shotId}`}
            title={`Shot ${s.idx} · ${s.name} · ${clock(s.start)}–${clock(s.end)}`}
            className={`@container absolute inset-y-0 flex items-end text-white transition-opacity hover:opacity-85 ${i < segments.length - 1 ? "shadow-[inset_-2px_0_0_#fff]" : ""}`}
            style={{ left: `${s.left}%`, width: `${s.width}%`, background: s.color }}
          >
            <span className="hidden pb-1.5 pl-1.5 text-[11px] font-semibold leading-none tabular-nums @min-[18px]:inline">{s.idx}</span>
          </a>
        ))}
      </div>
      <div className="relative mt-1 h-5 border-t border-[var(--line)]">
        {ticks.map((t) => {
          const at = (t / total) * 100;
          const shift = at === 0 ? "" : at > 96 ? "-translate-x-full" : "-translate-x-1/2";
          return (
            <span key={t} className={`absolute top-0 flex flex-col items-center ${shift}`} style={{ left: `${at}%` }}>
              <span className="h-1 w-px bg-[var(--line)]" />
              <span className="mt-0.5 font-mono text-[11px] leading-none tabular-nums text-[var(--muted)]">{mmss(t)}</span>
            </span>
          );
        })}
      </div>
      <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-[13px] text-[var(--ink)]">
        {legend.map((l) => (
          <li key={l.label} className="flex items-center gap-1.5">
            <Dot color={l.color} />
            {l.name}
            <span className="tabular-nums text-[var(--muted)]">{l.seconds.toFixed(1)} s</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function ShotRow({ s }: { s: Shot }) {
  const frames = [s.frameFirst, s.frameLast].filter((f, i, a): f is string => !!f && a.indexOf(f) === i);
  return (
    <li id={`shot-${s.shotId}`} className="grid scroll-mt-24 gap-5 p-5 md:grid-cols-[200px_1fr] lg:p-6">
      <div className={`grid max-w-[280px] gap-2 md:max-w-none ${frames.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
        {frames.map((f, i) => (
          <figure key={f} className="flex flex-col gap-1">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={fileUrl(f)!} alt={`Shot ${s.idx} ${i === 0 ? "first" : "last"} frame`} loading="lazy"
              className={`w-full rounded-[8px] border border-[var(--line)] object-cover ${INSET}`} />
            {frames.length > 1 && <figcaption className={LABEL}>{i === 0 ? "First" : "Last"}</figcaption>}
          </figure>
        ))}
        {!frames.length && <div className={`flex aspect-[9/16] items-center justify-center rounded-[8px] text-[13px] text-[var(--muted)] ${INSET}`}>No frame</div>}
      </div>
      <div className="flex min-w-0 flex-col gap-3 text-sm leading-[22px]">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span className="font-mono text-[12px] tabular-nums text-[var(--muted)]">{pad2(s.idx)}</span>
          <span className="font-mono text-[12px] tabular-nums text-[var(--muted)]">
            {clock(s.start)}–{clock(s.end)} · {(s.end - s.start).toFixed(1)}s
          </span>
          <LabelChip value={s.label} />
          {s.role && <span className="text-[13px] text-[var(--muted)]">{s.role}</span>}
        </div>
        {s.toolLabel && s.toolLabel !== s.label && (
          <p className="text-[13px] leading-[18px] text-[var(--muted)]">Tools first guessed <i>{label(s.toolLabel).name}</i>; the frame review corrected it.</p>
        )}
        {s.point && <p className="text-base font-medium leading-6 text-[var(--ink)]">{s.point}</p>}
        {s.description && <p className="text-[var(--ink-2,#3a3a40)]">{s.description}</p>}
        {s.said && (
          <blockquote className="border-l-2 border-[var(--line)] pl-3 text-[var(--ink)]">
            <span className={`${LABEL} mr-2`}>Said</span>“{s.said}”
          </blockquote>
        )}
        {(s.camera || s.light) && (
          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
            {s.camera && <div><dt className={LABEL}>Camera</dt><dd className="mt-0.5 text-[13px] leading-[18px] text-[var(--ink-2,#3a3a40)]">{s.camera}</dd></div>}
            {s.light && <div><dt className={LABEL}>Light</dt><dd className="mt-0.5 text-[13px] leading-[18px] text-[var(--ink-2,#3a3a40)]">{s.light}</dd></div>}
          </dl>
        )}
        {!!s.evidence?.length && (
          <details className="text-[13px] text-[var(--muted)]">
            <summary className="cursor-pointer hover:text-[var(--ink)]">Evidence ({s.evidence.length})</summary>
            <ul className="mt-1 list-disc pl-5">{s.evidence.map((e, i) => <li key={i}>{e}</li>)}</ul>
          </details>
        )}
      </div>
    </li>
  );
}

function Breakdown({ ad, shots, fallbackVideo }: { ad: SourceAd | null; shots: Shot[]; fallbackVideo: string | null }) {
  const mix = ad?.mix?.length ? ad.mix : mixFromShots(shots);
  const duration = ad?.duration ?? null;
  const storyboard = ad?.storyboard ?? null;
  const story = !!(ad?.storySummary || ad?.hook || ad?.highlights?.length);
  const hasSide = story || mix.length > 0 || !!storyboard;
  return (
    <Section title="Shot by shot" sub="How the original was made: every cut, what it shows and what it says.">
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,420px)_1fr]">
        <Panel bodyClassName="p-3">
          <OriginalVideo ad={ad} fallbackVideo={fallbackVideo} />
        </Panel>
        {hasSide && (
          <Panel bodyClassName={DIVIDE}>
            {story && (
              <div className="p-5 lg:p-6">
                <h3 className="text-sm font-semibold text-[var(--ink)]">What makes it work</h3>
                {ad?.storySummary && <p className="mt-2 text-[15px] leading-6 text-[var(--ink)]">{ad.storySummary}</p>}
                {ad?.hook && <p className="mt-3 text-sm leading-[22px]"><span className="font-medium">Hook:</span> {ad.hook}</p>}
                {!!ad?.highlights?.length && (
                  <ul className="mt-3 list-disc space-y-1 pl-5 text-sm leading-[22px] text-[var(--ink-2,#3a3a40)] marker:text-[var(--muted)]">
                    {ad.highlights.filter(Boolean).map((h, i) => <li key={i}>{h}</li>)}
                  </ul>
                )}
              </div>
            )}
            {mix.length > 0 && (
              <div className="p-5 lg:p-6">
                <h3 className="mb-3 text-sm font-semibold text-[var(--ink)]">How it was made</h3>
                <MixBar mix={mix} />
                <p className="mt-3 text-[13px] leading-[18px] tabular-nums text-[var(--muted)]">
                  {ad?.shotCount ?? shots.length} shots{duration ? <> · {clock(duration)}</> : null}
                  {ad?.tempoBpm ? <> · music about {Math.round(ad.tempoBpm)} BPM</> : null}
                  {" · "}reviewed {ad?.reviewedBy ? `by ${ad.reviewedBy} looking at every frame` : "by tools only"}
                </p>
              </div>
            )}
            {storyboard && (
              <div className="p-5 lg:p-6">
                <h3 className="mb-3 text-sm font-semibold text-[var(--ink)]">Storyboard</h3>
                {isImage(storyboard) ? (
                  <a href={fileUrl(storyboard)!} target="_blank" rel="noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={fileUrl(storyboard)!} alt="Storyboard of every shot" loading="lazy" className="w-full rounded-[8px] border border-[var(--line)]" />
                  </a>
                ) : (
                  <a className="text-sm underline underline-offset-2" href={fileUrl(storyboard)!} target="_blank" rel="noreferrer">Open the storyboard</a>
                )}
              </div>
            )}
          </Panel>
        )}
      </div>
      <div className="mt-6">
        <Timeline shots={shots} duration={duration} />
      </div>
      {shots.length > 0 ? (
        <Panel className="mt-6" bodyClassName="">
          <ol className={DIVIDE}>{shots.map((s) => <ShotRow key={s.shotId} s={s} />)}</ol>
        </Panel>
      ) : (
        <Panel className="mt-6"><p className="text-sm text-[var(--muted)]">The shots haven&apos;t synced yet.</p></Panel>
      )}
    </Section>
  );
}

function YourVersion({ g, brand }: { g: Generation; brand: { id: string; name: string; demo: boolean } | null }) {
  const plan = readPlan(g.plan);
  const script = (g.script ?? []) as ScriptLine[];
  const captions = ((g.captions ?? []) as Cue[]).filter((c) => !c.skip && c.text);
  if (!script.length && !captions.length && !plan?.shots.length) return null;
  return (
    <Section
      title={brand ? `Rewritten for ${brand.name}` : "Rewritten for your brand"}
      sub={<>Same structure and timing, new words from the brand kit.{brand?.demo && " DEMO brand: the facts are made up."}{brand && <> <Link className="underline underline-offset-2 hover:text-[var(--ink)]" href={`/brands/${brand.id}`}>Brand kit</Link></>}</>}
    >
      {script.length > 0 && (
        <Panel title="Script: original → yours" bodyClassName="px-5 pb-2 pt-3 lg:px-6">
          <div className={`hidden grid-cols-[90px_1fr_1fr] gap-4 border-b pb-2 ${RULE} md:grid`}>
            <span className={LABEL}>Time</span><span className={LABEL}>Original</span><span className={LABEL}>Yours</span>
          </div>
          <ol className={DIVIDE}>
            {script.map((l, i) => {
              const owner = OWNER_PREFIX.test(l.text);
              return (
                <li key={i} className="grid gap-1 py-3 text-sm leading-[22px] md:grid-cols-[90px_1fr_1fr] md:gap-4">
                  <span className="font-mono text-[12px] tabular-nums text-[var(--muted)]">{clock(l.start)}</span>
                  <span className="text-[var(--muted)] line-through decoration-[var(--line)]">{l.source}</span>
                  <span
                    className={owner ? `border-l-2 border-[var(--data-2,#d9702a)] px-2.5 py-1 text-[var(--ink)] ${INSET}` : "font-medium text-[var(--ink)]"}
                  >
                    {l.text}
                  </span>
                </li>
              );
            })}
          </ol>
        </Panel>
      )}
      {(captions.length > 0 || (plan && (plan.music || plan.caption_style || plan.needs_from_owner?.length))) && (
        <div className="mt-6 grid items-start gap-6 lg:grid-cols-2">
          {captions.length > 0 && (
            <Panel title="On-screen text" bodyClassName="px-5 pb-3 pt-2 lg:px-6">
              <ol className={DIVIDE}>
                {captions.map((c, i) => (
                  <li key={i} className="flex gap-3 py-2 text-sm leading-[22px]">
                    <span className="w-28 shrink-0 font-mono text-[12px] leading-[22px] tabular-nums text-[var(--muted)]">{clock(c.t0)}–{clock(c.t1)}</span>
                    <span className="text-[var(--ink)]">{c.text}</span>
                  </li>
                ))}
              </ol>
            </Panel>
          )}
          {plan && (plan.music || plan.caption_style || plan.needs_from_owner?.length) && (
            <Panel title="Plan notes">
              <dl className="flex flex-col gap-3 text-sm leading-[22px]">
                {plan.music && (plan.music.bpm || plan.music.mood) && (
                  <div><dt className={LABEL}>Music</dt><dd className="mt-0.5">{plan.music.bpm ? `${plan.music.bpm} BPM. ` : ""}{plan.music.mood}</dd></div>
                )}
                {plan.caption_style && <div><dt className={LABEL}>Captions</dt><dd className="mt-0.5">{plan.caption_style}</dd></div>}
                {!!plan.needs_from_owner?.length && (
                  <div>
                    <dt className={LABEL}>Needs from the brand</dt>
                    <dd><ul className="mt-1 list-disc pl-5 text-[var(--ink-2,#3a3a40)] marker:text-[var(--muted)]">{plan.needs_from_owner.map((n, i) => <li key={i}>{n}</li>)}</ul></dd>
                  </div>
                )}
              </dl>
            </Panel>
          )}
        </div>
      )}
      {!!plan?.shots.length && (
        <Panel title="Shot plan" meta={`${plan.shots.length} shots`} className="mt-6" bodyClassName="px-5 pb-1 lg:px-6">
          <ol className={DIVIDE}>
            {plan.shots.map((s, i) => (
              <li key={s.id ?? i} className="grid gap-4 py-4 md:grid-cols-[140px_1fr]">
                <div>
                  {s.reference_thumb && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={fileUrl(s.reference_thumb)!} alt="" loading="lazy" className="mb-1.5 w-full rounded-[8px] border border-[var(--line)]" />
                  )}
                  <span className="font-mono text-[12px] tabular-nums text-[var(--muted)]">{clock(s.start)}–{clock(s.end)}</span>
                </div>
                <div className="flex flex-col gap-1.5 text-sm leading-[22px]">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    <LabelChip value={s.label} />
                    {s.mode && <span className="text-[13px] text-[var(--ink-2,#3a3a40)]">{s.mode}</span>}
                    {s.role && <span className="text-[13px] text-[var(--muted)]">{s.role}</span>}
                  </div>
                  {s.what && <p className="text-[var(--ink)]">{s.what}</p>}
                  {!!s.new_text?.length && (
                    <p className="text-[13px] leading-[18px] text-[var(--muted)]">
                      <span className="font-medium text-[var(--ink-2,#3a3a40)]">On screen:</span> {s.new_text.join(" · ")}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </Panel>
      )}
    </Section>
  );
}

function Finished({ g }: { g: Generation }) {
  const plan = readPlan(g.plan);
  const parts = postParts(g.description, g.script as ScriptLine[] | null, g.captions as Cue[] | null, plan?.needs_from_owner);
  const video = fileUrl(g.finalVideo);
  return (
    <Section title="Your video" id="video">
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,420px)_1fr]">
        <Panel bodyClassName="p-3">
          {video ? (
            <>
              <video controls playsInline preload="metadata" className="mx-auto max-h-[72vh] w-full rounded-[10px] bg-black object-contain" src={video} />
              <div className="px-1 pb-1 pt-3">
                <a href={video} download className={GHOST}>
                  Download <span aria-hidden>↓</span>
                </a>
              </div>
            </>
          ) : (
            <p className="p-2 text-sm text-[var(--muted)]">The final video hasn&apos;t synced yet.</p>
          )}
        </Panel>
        <div id="copy" className="scroll-mt-24">
          <Panel title="Copy for the post" bodyClassName={parts.length ? "px-5 pb-1 lg:px-6" : undefined}>
            {parts.length ? (
              <div className={DIVIDE}>
                {parts.map((p) => (
                  <div key={p.title} className="py-4">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <h4 className={LABEL}>{p.title}</h4>
                      <CopyButton text={p.body} />
                    </div>
                    {p.lines ? (
                      <ul className="flex flex-col gap-1 text-sm leading-[22px] text-[var(--ink)]">{p.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
                    ) : (
                      <p className="whitespace-pre-line text-sm leading-[22px] text-[var(--ink)]">{p.body}</p>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-[var(--muted)]">No description yet.</p>
            )}
          </Panel>
        </div>
      </div>
    </Section>
  );
}

/** Placeholder rows while there is no breakdown yet (pulse only while a worker is on it). */
function BreakdownPlaceholder({ active }: { active: boolean }) {
  const bar = `rounded-full bg-[var(--track)] ${active ? "animate-pulse" : ""}`;
  return (
    <Panel bodyClassName={DIVIDE}>
      {[1, 2, 3].map((i) => (
        <div key={i} className="flex gap-4 p-5">
          <div className={`aspect-[9/16] w-16 shrink-0 rounded-[8px] bg-[var(--track)] ${active ? "animate-pulse" : ""}`} />
          <div className="flex flex-1 flex-col gap-2 pt-1">
            <div className={`h-2.5 w-1/4 ${bar}`} />
            <div className={`h-2.5 w-5/6 ${bar}`} />
            <div className={`h-2.5 w-2/3 ${bar}`} />
          </div>
        </div>
      ))}
    </Panel>
  );
}

async function Content({ params }: { params: PageProps<"/wizard/[id]">["params"] }) {
  const { id } = await params;
  if (!/^\d+$/.test(id) || Number(id) > MAX_SERIAL) notFound();
  const jobId = Number(id);
  const db = getDb();
  const [job] = await db.select({ ...getTableColumns(schema.jobs), stalled: STALLED }).from(schema.jobs).where(eq(schema.jobs.id, jobId));
  if (!job) notFound();

  const [[scout], [campaign], [g]] = await Promise.all([
    db.select({
      page: schema.scoutAds.page, video: schema.scoutAds.video, strip: schema.scoutAds.strip, libraryUrl: schema.scoutAds.libraryUrl,
      seconds: schema.scoutAds.seconds,
    }).from(schema.scoutAds).where(and(eq(schema.scoutAds.campaign, job.campaign), eq(schema.scoutAds.adId, job.adId))),
    db.select({ slug: schema.campaigns.slug, niche: schema.campaigns.niche, brandId: schema.campaigns.brandId, autoApproveUsd: schema.campaigns.autoApproveUsd })
      .from(schema.campaigns).where(eq(schema.campaigns.slug, job.campaign)),
    job.generationId ? db.select().from(schema.generations).where(eq(schema.generations.id, job.generationId)) : Promise.resolve([]),
  ]);

  // The breakdown hangs off the generation's ad id (the job folder's), not the Meta ad id on the job.
  const sourceId = g?.adId ?? null;
  const brandId = g?.brandId ?? campaign?.brandId ?? null;
  const [[source], shots, [brand]] = await Promise.all([
    sourceId ? db.select().from(schema.sourceAds).where(eq(schema.sourceAds.id, sourceId)) : Promise.resolve([]),
    sourceId ? db.select().from(schema.shots).where(eq(schema.shots.adId, sourceId)).orderBy(asc(schema.shots.idx)) : Promise.resolve([]),
    brandId ? db.select({ id: schema.brands.id, name: schema.brands.name, demo: schema.brands.demo }).from(schema.brands).where(eq(schema.brands.id, brandId)) : Promise.resolve([]),
  ]);

  const state = wizardState(job);
  const active = isActive(job);
  const brokenDown = !!(source || shots.length);
  const page = scout?.page ?? `Ad ${job.adId}`;
  const scoutVideo = fileUrl(scout?.video);
  const libraryUrl = scout?.libraryUrl ?? `https://www.facebook.com/ads/library/?id=${encodeURIComponent(job.adId)}`;

  return (
    <>
      {active && <JobPoller />}

      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <nav aria-label="Breadcrumb" className="mb-2 flex flex-wrap items-center gap-1.5 text-[13px] leading-[18px] text-[var(--muted)]">
            <Link href="/wizard" className="hover:text-[var(--ink)]">Ad Wizard</Link>
            <span aria-hidden>/</span>
            <span title={utc(job.createdAt)}>added {utcDay(job.createdAt)}</span>
          </nav>
          <h1 className="text-[32px] font-semibold leading-[38px] tracking-[-0.025em] text-[var(--ink)]">{page}</h1>
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[var(--muted)]">
            <StatusPill text={statusLabel(job)} tone={statusTone(job)} active={active} />
            <span>
              <Link href={`/campaigns/${job.campaign}`} className="hover:text-[var(--ink)] hover:underline">{campaign?.niche ?? job.campaign}</Link>
              {brand && <> · for <span className="font-medium text-[var(--ink)]">{brand.name}</span></>}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href={libraryUrl} target="_blank" rel="noreferrer" className={GHOST}>
            Meta Ad Library <span aria-hidden>↗</span>
          </a>
          <Link href={`/campaigns/${job.campaign}?ad=${encodeURIComponent(job.adId)}`} className={GHOST}>
            Back to the campaign ad
          </Link>
        </div>
      </header>

      {active && <Progress job={job} state={state} />}

      {state === "done" && g && <Finished g={g} />}

      {brokenDown ? (
        <Breakdown ad={source ?? null} shots={shots} fallbackVideo={scoutVideo} />
      ) : (
        <Section title="Shot by shot"
          sub={state === "failed" || state === "stalled" ? "The breakdown didn't finish. Retry below." : "The shot-by-shot breakdown shows up here as soon as it's done."}>
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,420px)_1fr]">
            <Panel bodyClassName="p-3"><OriginalVideo ad={null} fallbackVideo={scoutVideo} /></Panel>
            <BreakdownPlaceholder active={active} />
          </div>
        </Section>
      )}

      {g && <YourVersion g={g} brand={brand ?? null} />}

      <WizardActions
        jobId={job.id}
        state={state}
        step={job.step}
        error={job.error}
        priceUsd={job.priceUsd}
        limit={campaign?.autoApproveUsd ?? 2}
        finalVideo={fileUrl(g?.finalVideo)}
      />
    </>
  );
}

export default function WizardAdPage(props: PageProps<"/wizard/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={props.params} />
    </Suspense>
  );
}
