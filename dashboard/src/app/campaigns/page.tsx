import { Suspense } from "react";
import Link from "next/link";
import { desc, ne } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { Loading, PageTitle } from "@/components/ui";
import { fileUrl } from "@/lib/labels";
import { MARKET_FLAGS, MARKET_NAMES } from "@/lib/adStats";

/** Which ads lead the cover collage: the ones to remake first, then ideas to steal, then the rest. */
const LIST_ORDER: Record<string, number> = { remake: 0, steal_hook: 1, steal_look: 2 };

type AdRow = { campaign: string; list: string; rank: number; page: string | null; days: number | null; strip: string | null };

const fmt = (n: number | null | undefined) => (n == null ? "–" : n.toLocaleString("en-GB"));

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-11-23 02:14" → "23 Nov 2026" (fixed UTC text, no locale formatting). */
const day = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1] ?? m[2]} ${m[1]}` : iso;
};

/** Frame 0 of a 9-frame horizontal strip, cropped to a tile. */
function Frame({ src, className = "" }: { src: string | null; className?: string }) {
  return (
    <div
      className={`bg-[var(--surface-2)] bg-no-repeat ${className}`}
      style={src ? { backgroundImage: `url("${src}")`, backgroundSize: "900% 100%", backgroundPosition: "0 0" } : undefined}
    />
  );
}

/** Three equal slots, each close to a vertical frame's shape (about 136×240), so frames aren't stretched. */
function Collage({ strips, note = "No frames yet" }: { strips: string[]; note?: string }) {
  if (!strips.length) {
    return (
      <div className="relative grid h-full grid-cols-3 gap-px bg-[var(--rule)]">
        {[0, 1, 2].map((i) => <div key={i} className="bg-[var(--surface-2)]" />)}
        <span className="absolute inset-0 grid place-items-center text-[13px] text-[var(--muted)]">{note}</span>
      </div>
    );
  }
  return (
    <div className="grid h-full grid-cols-3 gap-px bg-[var(--line)]">
      {[0, 1, 2].map((i) => <Frame key={i} src={strips[i] ?? null} className="h-full" />)}
    </div>
  );
}

/** A dashboard-started scout's state, as a small pill on the card cover. Lime only for the live dot. */
const SCOUT_BADGE: Record<string, { label: string; dot: string; live?: boolean }> = {
  queued: { label: "Queued", dot: "bg-[var(--data-other)]" },
  running: { label: "Scouting", dot: "bg-[var(--accent)] shadow-[0_0_0_1px_rgba(12,12,13,0.2)]", live: true },
  failed: { label: "Failed", dot: "bg-[var(--danger,#b42318)]" },
};

/** "585 scanned" with the figure in ink. */
function Fig({ n, children }: { n: string; children: React.ReactNode }) {
  return (
    <span className="whitespace-nowrap">
      <b className="font-medium tabular-nums text-[var(--ink)]">{n}</b> {children}
    </span>
  );
}

async function Campaigns() {
  const db = getDb();
  const [camps, brands, ads] = await Promise.all([
    db.select().from(schema.campaigns).orderBy(desc(schema.campaigns.updatedAt)),
    db.select({ id: schema.brands.id, name: schema.brands.name }).from(schema.brands),
    db
      .select({
        campaign: schema.scoutAds.campaign, list: schema.scoutAds.list, rank: schema.scoutAds.rank,
        page: schema.scoutAds.page, days: schema.scoutAds.days, strip: schema.scoutAds.strip,
      })
      .from(schema.scoutAds)
      .where(ne(schema.scoutAds.list, "dropped")),
  ]);

  if (!camps.length) {
    return (
      <div className="rounded-[var(--panel-radius)] border border-[var(--line)] bg-[var(--surface)] p-6 lg:p-8">
        <p className="text-[20px] font-semibold leading-[26px] tracking-[-0.015em]">No campaigns yet</p>
        <p className="mt-1.5 max-w-lg text-[14px] leading-[22px] text-[var(--muted)]">
          Tell the scout the niche, keywords and the ad you want; it finds what&apos;s already working in Meta&apos;s Ad Library.
        </p>
        <Link href="/campaigns/new" className="mt-5 inline-flex h-9 items-center rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 text-sm font-medium text-[var(--ink)] transition-colors hover:border-[var(--hover-line,rgba(12,12,13,.2))]">
          Scout a new campaign
        </Link>
      </div>
    );
  }

  const brandName = new Map(brands.map((b) => [b.id, b.name]));
  const byCampaign = new Map<string, AdRow[]>();
  for (const a of ads) {
    const list = byCampaign.get(a.campaign) ?? [];
    list.push(a);
    byCampaign.set(a.campaign, list);
  }

  return (
    <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
      {camps.map((c) => {
        const s = (c.stats ?? {}) as Record<string, unknown>;
        const num = (k: string) => (typeof s[k] === "number" ? (s[k] as number) : null);
        const rows = byCampaign.get(c.slug) ?? [];
        const count = (...lists: string[]) => rows.filter((r) => lists.includes(r.list)).length;
        const strips = [...rows]
          .filter((r) => r.strip)
          .sort((x, y) => (LIST_ORDER[x.list] ?? 9) - (LIST_ORDER[y.list] ?? 9) || x.rank - y.rank)
          .slice(0, 3)
          .map((r) => fileUrl(r.strip) as string);
        const longest = rows.reduce<AdRow | null>((m, r) => (r.days != null && (!m || r.days > (m.days ?? -1)) ? r : m), null);
        const markets = Array.isArray(s.markets) ? (s.markets as string[]).map((m) => MARKET_NAMES[m] ?? m) : [];
        const scouted = typeof s.time === "string" ? s.time : null;
        const badge = SCOUT_BADGE[c.scoutStatus ?? ""];
        const coverNote = c.scoutStatus === "queued" ? "Waiting for the scout" : c.scoutStatus === "running" ? "Scouting Meta's Ad Library…" : "No ads yet";
        const brand = brandName.get(c.brandId ?? "") ?? c.brandId ?? c.slug;

        return (
          <Link
            key={c.slug}
            href={`/campaigns/${c.slug}`}
            className="group flex flex-col overflow-hidden rounded-[var(--panel-radius)] border border-[var(--line)] bg-[var(--surface)] transition-colors hover:border-[var(--hover-line,rgba(12,12,13,.2))]"
          >
            <div className="relative aspect-[17/10] overflow-hidden border-b border-[var(--line)]">
              <Collage strips={strips} note={coverNote} />
              {!!strips.length && <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/50 to-transparent" />}
              {badge && (
                <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-white/90 px-2.5 py-1 text-[12px] font-medium leading-4 text-[var(--ink)] backdrop-blur">
                  <span aria-hidden className={`size-1.5 rounded-full ${badge.dot} ${badge.live ? "animate-pulse" : ""}`} />
                  {badge.label}
                </span>
              )}
              <div className={`absolute inset-x-4 bottom-3 flex min-w-0 items-center gap-2 text-[13px] font-medium leading-[18px] ${strips.length ? "text-white" : "text-[var(--ink)]"}`}>
                <span className="truncate">{brand}</span>
                {!!markets.length && (
                  <span className="flex shrink-0 items-center" title={markets.join(", ")}>
                    {markets.map((m) => <span key={m} className="flag">{MARKET_FLAGS[m] ?? m}</span>)}
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-1 flex-col px-5 pb-4 pt-4">
              <h2 className="text-[18px] font-semibold leading-6 tracking-[-0.01em] text-[var(--ink)] first-letter:uppercase">
                {c.niche ?? c.slug}
              </h2>
              <p className="mt-0.5 truncate text-[13px] leading-[18px] text-[var(--muted)]">
                {markets.length ? markets.join(" · ") : c.slug}
              </p>

              <p className="mt-3 flex flex-wrap gap-x-1.5 text-[13px] leading-5 text-[var(--muted)]">
                <Fig n={fmt(num("ads_found"))}>scanned</Fig>
                <span aria-hidden>·</span>
                <Fig n={fmt(num("relevant"))}>relevant</Fig>
                <span aria-hidden>·</span>
                <Fig n={fmt(count("remake"))}>to remake</Fig>
                <span aria-hidden>·</span>
                <Fig n={fmt(count("steal_hook", "steal_look"))}>to borrow</Fig>
              </p>

              <div className="mt-auto pt-4">
                <div className="flex items-center justify-between gap-3 border-t border-[var(--rule)] pt-3 text-[13px] leading-[18px] text-[var(--muted)]">
                  <span className="min-w-0 truncate" title={longest?.page ? `Longest-running ad: ${longest.page}` : undefined}>
                    {longest?.days != null ? (
                      <>Longest run <b className="font-medium tabular-nums text-[var(--ink)]">{longest.days}</b> d{longest.page ? ` · ${longest.page}` : ""}</>
                    ) : "No run dates yet"}
                  </span>
                  <span className="shrink-0 tabular-nums" title={scouted ?? undefined}>
                    {scouted ? `Scouted ${day(scouted)}` : `Added ${day((c.createdAt ?? c.updatedAt).toISOString())}`}
                  </span>
                </div>
              </div>
            </div>
          </Link>
        );
      })}
    </div>
  );
}

export default function CampaignsPage() {
  return (
    <>
      <PageTitle title="Campaigns" sub="Ads found in Meta's Ad Library for the ad a client wants, sorted into what to remake and what to borrow.">
        <Link href="/campaigns/new" className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--accent)] pl-3.5 pr-4 text-sm font-semibold text-[var(--accent-ink)] shadow-[inset_0_0_0_1px_rgba(12,12,13,0.08)] transition hover:brightness-95">
          <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden><path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          New campaign
        </Link>
      </PageTitle>
      <Suspense fallback={<Loading />}>
        <Campaigns />
      </Suspense>
    </>
  );
}
