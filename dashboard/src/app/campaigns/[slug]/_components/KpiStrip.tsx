import type { CampaignSummary } from "@/lib/adStats";
import { pct } from "@/lib/chartMath";
import { LABEL, RULED_GRID } from "./charts/ui";

/**
 * Headline figures for a campaign, read left to right as a funnel:
 * scanned in the Ad Library → relevant → watched by Claude, then how long the ads have run.
 * No spend anywhere: Meta doesn't publish it for commercial ads.
 */

const fmt = (n: number | null | undefined) => (n == null ? "–" : n.toLocaleString("en-GB"));
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Cell({ label, value, unit, context, title, className = "" }: {
  label: string; value: string; unit?: string; context: string; title?: string; className?: string;
}) {
  return (
    <div className={`flex min-w-0 flex-col bg-[var(--surface)] p-5 lg:p-6 ${className}`}>
      <div className={LABEL}>{label}</div>
      <div className="mt-2 flex items-baseline gap-1">
        <span className="text-[28px] font-semibold leading-8 tracking-[-0.02em] tabular-nums">{value}</span>
        {unit && <span className="text-[14px] font-medium text-[var(--muted)]">{unit}</span>}
      </div>
      <p className="mt-1 truncate text-[13px] leading-[18px] text-[var(--muted)]" title={title ?? context}>{context}</p>
    </div>
  );
}

/** `dated` is how many ads have run dates: the population the median is taken over. */
export function KpiStrip({ summary, dated }: { summary: CampaignSummary; dated?: number }) {
  const s = summary;
  const markets = s.markets.length;
  const relevantPct = pct(s.relevant, s.scanned);
  const watchedPct = pct(s.watched, s.relevant);
  const relevantCtx = [
    relevantPct && `${relevantPct} of scanned`,
    s.advertisers != null && plural(s.advertisers, "advertiser"),
  ].filter(Boolean).join(" · ");

  return (
    <section aria-label="Campaign at a glance" className={`${RULED_GRID} grid-cols-2 lg:grid-cols-5`}>
      <Cell label="Scanned" value={fmt(s.scanned)} className="col-span-2 lg:col-span-1"
        context={markets ? `in ${plural(markets, "market")}` : "in Meta's Ad Library"} />
      <Cell label="Relevant" value={fmt(s.relevant)} context={relevantCtx || "to the ad wanted"} />
      <Cell label="Watched by Claude" value={fmt(s.watched)}
        context={watchedPct ? `${watchedPct} of relevant` : "shortlisted from the relevant ads"} />
      <Cell label="Longest running" value={fmt(s.longestDays)} unit={s.longestDays != null ? "d" : undefined}
        context={s.longestPage ?? "No run dates yet"} title={s.longestPage ?? undefined} />
      <Cell label="Median run" value={fmt(s.medianDays)} unit={s.medianDays != null ? "d" : undefined}
        context={dated != null ? `of ${plural(dated, "dated ad")}` : "of the ads with run dates"} />
    </section>
  );
}
