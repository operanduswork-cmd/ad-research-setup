import Link from "next/link";
import { MARKET_FLAGS, PLATFORM_NAMES, dayBins, longevity, median, tally, type AdView } from "@/lib/adStats";
import { binLabel, clip, jitter, logPos, logTicks, pct } from "@/lib/chartMath";
import { DATA_1, GRID, INK_2, LABEL, RULED_GRID } from "./charts/ui";

/** Small hand-drawn charts over the campaign's ads. Server-compatible: no hooks, no chart library. */

const isNum = (n: number | null): n is number => n != null && Number.isFinite(n);
const titleCase = (s: string) => s.toLowerCase().replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
const platformName = (p: string) => PLATFORM_NAMES[p] ?? titleCase(p);
const ads1 = (n: number) => `${n} ad${n === 1 ? "" : "s"}`;
const at = (r: number) => `${(r * 100).toFixed(3)}%`;

/** One cell of the charts panel: title on the left, optional label on the right. */
function Chart({ title, note, noteTitle, children, className = "" }: {
  title: string; note?: string; noteTitle?: string; children: React.ReactNode; className?: string;
}) {
  return (
    <section className={`flex min-w-0 flex-col bg-[var(--surface)] p-5 lg:p-6 ${className}`}>
      <header className="mb-5 flex items-baseline justify-between gap-3">
        <h3 className="text-[14px] font-semibold leading-5">{title}</h3>
        {note && (
          <span title={noteTitle} className={`${LABEL} shrink-0 tabular-nums ${noteTitle ? "cursor-help underline decoration-dotted decoration-[var(--line)] underline-offset-4" : ""}`}>
            {note}
          </span>
        )}
      </header>
      {children}
    </section>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="flex flex-1 items-center py-8 text-[13px] leading-[18px] text-[var(--muted)]">{children}</p>;
}

function Flag({ market }: { market: string }) {
  const f = MARKET_FLAGS[market];
  return <span className="flag" aria-hidden>{f ?? "🌐"}</span>;
}

/** Value at the right of a bar: figure in ink, optional share in muted. */
function Value({ value, unit, share }: { value: number; unit?: string; share?: string | null }) {
  return (
    <span className="text-right text-[13px] font-medium leading-5 tabular-nums text-[var(--ink)]">
      {value}
      {unit && <span className="font-normal text-[var(--muted)]"> {unit}</span>}
      {share && <span className="ml-1.5 inline-block w-9 font-normal text-[var(--muted)]">{share}</span>}
    </span>
  );
}

/* 1. How long these ads have run: one dot per ad on a log scale. */

const BAND = 56; // px
const DOT = 7; // px

function DaysStrip({ ads }: { ads: AdView[] }) {
  const dated = ads.filter((a): a is AdView & { days: number } => isNum(a.days));
  const days = dated.map((a) => a.days);
  if (!dated.length) {
    return <Chart title="How long these ads have run" className="lg:col-span-7"><Empty>No run dates yet for these ads.</Empty></Chart>;
  }
  const max = Math.max(1, ...days);
  const x = (d: number) => logPos(d, max);
  const med = median(days) ?? 0;
  const medX = x(med);
  const longest = dated.reduce((m, a) => (a.days > m.days ? a : m));
  // The median label sits beside its line; the longest label ends at the right edge (its dot).
  // When the median is far right the two would meet, so the longest label takes its own row.
  const crowded = medX > 0.63;
  const ticks = logTicks(max);
  const bins = dayBins(days);
  const peak = Math.max(...bins.map((b) => b.count));
  const longestText = `${longest.days} d · ${clip(longest.page, 22)}`;

  return (
    <Chart title="How long these ads have run" note={`${ads1(dated.length)} with dates`} className="lg:col-span-7">
      <div className="mx-1">
        {crowded && (
          <div className="mb-1 truncate text-right text-[12px] font-medium leading-4 tabular-nums text-[var(--ink)]" title={`${longest.page}: ${longest.days} days`}>
            {longestText}
          </div>
        )}
        <div className="relative h-5">
          <span
            className={`absolute bottom-1 whitespace-nowrap text-[12px] font-medium leading-4 tabular-nums text-[var(--ink)] ${medX < 0.35 ? "pl-1.5" : "-translate-x-full pr-1.5"}`}
            style={{ left: at(medX) }}
          >
            median {med} d
          </span>
          {!crowded && (
            <span className="absolute bottom-1 right-0 max-w-[35%] truncate text-right text-[12px] font-medium leading-4 tabular-nums text-[var(--ink)]" title={`${longest.page}: ${longest.days} days`}>
              {longestText}
            </span>
          )}
        </div>

        <div className="relative border-b border-[var(--line)]" style={{ height: BAND }}>
          {ticks.map((t) => (
            <span key={t} aria-hidden className="absolute inset-y-0 w-px" style={{ left: at(x(t)), background: GRID }} />
          ))}
          {dated.map((a) => (
            <span
              key={a.adId}
              title={`${a.page} · ${a.days} d · ${a.marketName}`}
              className="absolute rounded-full"
              style={{
                left: at(x(a.days)),
                top: `${(jitter(a.adId) * (BAND - DOT - 4) + 2).toFixed(1)}px`,
                width: DOT,
                height: DOT,
                marginLeft: -DOT / 2,
                background: `color-mix(in srgb, ${INK_2} 55%, transparent)`,
                boxShadow: "0 0 0 1.5px #fff",
              }}
            />
          ))}
          <span
            title={`Median: ${med} days`}
            className="absolute -top-1 bottom-0 w-[2px] -translate-x-1/2"
            style={{ left: at(medX), background: DATA_1 }}
          />
        </div>

        <div className="relative mt-1.5 h-4 text-[12px] leading-4 tabular-nums text-[var(--muted)]" aria-hidden>
          {ticks.map((t, i) => {
            const last = i === ticks.length - 1;
            const edge = i === 0 ? "" : last ? "-translate-x-full" : "-translate-x-1/2";
            // On narrow screens, drop a label that sits too close to the next one (the max label always shows).
            const tight = !last && i > 0 && x(ticks[i + 1]) - x(t) < 0.14;
            return (
              <span key={t} className={`absolute whitespace-nowrap ${edge} ${tight ? "max-sm:hidden" : ""}`} style={{ left: at(x(t)) }}>
                {i === ticks.length - 1 ? `${t} d` : t}
              </span>
            );
          })}
        </div>
      </div>

      <p className="mt-5 flex flex-wrap gap-x-1.5 gap-y-1 text-[12px] leading-4 tabular-nums text-[var(--muted)]">
        {bins.map((b, i) => (
          <span key={b.label} className={b.count === peak ? "text-[var(--ink)]" : undefined} title={`${ads1(b.count)} running ${binLabel(b)}`}>
            {i > 0 && <span aria-hidden className="mr-1.5 text-[var(--muted)]">·</span>}
            {binLabel(b)} <span className="font-medium">{b.count}</span>
          </span>
        ))}
      </p>
    </Chart>
  );
}

/* 2. Longest-running advertisers: ranked rows with a bar from a shared zero. */

function Leaderboard({ ads }: { ads: AdView[] }) {
  const rows = longevity(ads);
  const max = rows[0]?.days ?? 0;
  return (
    <Chart title="Longest-running advertisers" note={rows.length ? `Top ${rows.length}` : undefined} className="lg:col-span-5">
      {!rows.length ? (
        <Empty>No run dates yet for these ads.</Empty>
      ) : (
        <ol className="-mx-2 divide-y divide-[var(--rule,#ecebe6)]">
          {rows.map((r, i) => (
            <li key={r.adId}>
              <Link
                href={`?ad=${encodeURIComponent(r.adId)}`}
                scroll={false}
                title={`${r.page} · ${r.days} days · ${r.market}`}
                className="grid grid-cols-[1.25rem_minmax(0,8.5rem)_minmax(2.5rem,1fr)_3.75rem] items-center gap-3 rounded-lg px-2 py-2 sm:grid-cols-[1.25rem_minmax(0,12rem)_minmax(2.5rem,1fr)_3.75rem] lg:grid-cols-[1.25rem_minmax(0,8.5rem)_minmax(2.5rem,1fr)_3.75rem] xl:grid-cols-[1.25rem_minmax(0,12rem)_minmax(2.5rem,1fr)_3.75rem] transition-colors hover:bg-[var(--surface-2,#fafaf8)]"
              >
                <span className="font-mono text-[12px] leading-4 text-[var(--muted)] tabular-nums">{i + 1}</span>
                <span className="min-w-0">
                  <span className="block truncate text-[14px] font-medium leading-5">{r.page}</span>
                  <span className="flex items-center gap-1 text-[13px] leading-[18px] text-[var(--muted)]">
                    <Flag market={r.market} />
                    <span className="truncate">{r.market === "?" ? "Unknown" : r.market}</span>
                  </span>
                </span>
                <span className="h-1">
                  <span
                    className="block h-full rounded-r-[2px]"
                    style={{ width: `max(2px, ${max ? at(r.days / max) : "0%"})`, background: i === 0 ? DATA_1 : INK_2 }}
                  />
                </span>
                <Value value={r.days} unit="d" />
              </Link>
            </li>
          ))}
        </ol>
      )}
    </Chart>
  );
}

/* 3 and 4. Compact ranked bars, each scaled 0 → all ads so the two panels compare. */

function Bars({ rows, total }: { rows: { key: string; label: React.ReactNode; name: string; count: number }[]; total: number }) {
  return (
    <ul className="flex flex-col gap-2.5">
      {rows.map((r) => (
        <li key={r.key} title={`${r.name}: ${ads1(r.count)} of ${total} (${pct(r.count, total) ?? "–"})`}
          className="grid grid-cols-[minmax(0,7.5rem)_minmax(2rem,1fr)_5.5rem] sm:grid-cols-[minmax(0,9.5rem)_minmax(2rem,1fr)_5.5rem] items-center gap-3">
          <span className="flex min-w-0 items-center gap-1.5 text-[14px] leading-5">{r.label}</span>
          <span className="h-1.5">
            <span className="block h-full rounded-r-[2px]" style={{ width: `max(2px, ${total ? at(Math.min(1, r.count / total)) : "0%"})`, background: INK_2 }} />
          </span>
          <Value value={r.count} share={pct(r.count, total)} />
        </li>
      ))}
    </ul>
  );
}

function Markets({ ads }: { ads: AdView[] }) {
  const rows = tally(ads.map((a) => a.marketName || "?")).map((r) => {
    const name = r.key === "?" ? "Unknown" : r.key;
    return { key: r.key, name, count: r.count, label: <><Flag market={r.key} /><span className="truncate">{name}</span></> };
  });
  return (
    <Chart title="Where they run" note={rows.length ? ads1(ads.length) : undefined} className="lg:col-span-6">
      {!rows.length ? <Empty>No ads watched yet.</Empty> : <Bars rows={rows} total={ads.length} />}
    </Chart>
  );
}

function Placements({ ads }: { ads: AdView[] }) {
  const counts = new Map<string, number>();
  for (const a of ads) for (const p of new Set(a.platforms)) counts.set(p, (counts.get(p) ?? 0) + 1);
  const rows = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([p, c]) => {
    const name = platformName(p);
    return { key: p, name, count: c, label: <span className="truncate">{name}</span> };
  });
  return (
    <Chart title="Placements" note={rows.length ? `Share of ${ads1(ads.length)}` : undefined}
      noteTitle="Ads can run on several placements." className="lg:col-span-6">
      {!rows.length ? <Empty>No placement data for these ads.</Empty> : <Bars rows={rows} total={ads.length} />}
    </Chart>
  );
}

export function InsightCharts({ ads }: { ads: AdView[] }) {
  return (
    <section aria-label="What the scouted ads have in common" className={`${RULED_GRID} lg:grid-cols-12`}>
      <DaysStrip ads={ads} />
      <Leaderboard ads={ads} />
      <Markets ads={ads} />
      <Placements ads={ads} />
    </section>
  );
}
