"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import {
  filterAds, GROUPS, PLATFORM_NAMES, searchAds, shapeOf, sortAds, sortByColumn, tally,
  type AdView, type ColumnKey, type Filters, type Group, type Shape,
} from "@/lib/adStats";
import { AdDrawer } from "./AdDrawer";
import { AdTable, ShapeIcon, type RowHeight, type Section, type SortState } from "./AdTable";
import { AdTile, flagOf } from "./AdTile";
import { PlatformIcons } from "./PlatformIcons";

type SortField = SortState["key"];
const SORTS: { key: SortField; label: string; desc: string; asc: string }[] = [
  { key: "rank", label: "Rank", desc: "Best first", asc: "Worst first" },
  { key: "days", label: "Days running", desc: "Longest first", asc: "Shortest first" },
  { key: "score", label: "Score", desc: "Highest first", asc: "Lowest first" },
  { key: "versions", label: "Versions", desc: "Most first", asc: "Fewest first" },
  { key: "likes", label: "Page likes", desc: "Most first", asc: "Fewest first" },
  { key: "started", label: "Started", desc: "Newest first", asc: "Oldest first" },
];
const SHAPES: { key: Shape; label: string }[] = [
  { key: "vertical", label: "Vertical" },
  { key: "square", label: "Square" },
  { key: "landscape", label: "Landscape" },
];
type GroupBy = "none" | "group" | "market";
const GROUP_BYS: { key: GroupBy; label: string }[] = [
  { key: "none", label: "None" },
  { key: "group", label: "List" },
  { key: "market", label: "Market" },
];

const GROUP_KEYS = new Set<string>(GROUPS.map((g) => g.key));
const SHAPE_KEYS = new Set<string>(SHAPES.map((s) => s.key));
const SORT_KEYS = new Set<string>(SORTS.map((s) => s.key));
const RESET_PARAMS = ["q", "g", "m", "p", "shape", "sort", "dir", "group"] as const;

type View = "grid" | "gallery";
type State = Filters & { q: string; sort: SortField; dir: "asc" | "desc"; groupBy: GroupBy; view: View; ad: string | null };

const list = (v: string | null) => (v ? v.split(",").map((x) => x.trim()).filter(Boolean) : []);

function parse(p: URLSearchParams): State {
  const sort = p.get("sort") ?? "rank";
  const group = p.get("group");
  return {
    q: p.get("q") ?? "",
    groups: list(p.get("g")).filter((g) => GROUP_KEYS.has(g)) as Group[],
    markets: list(p.get("m")),
    platforms: list(p.get("p")),
    shapes: list(p.get("shape")).filter((s) => SHAPE_KEYS.has(s)) as Shape[],
    sort: (SORT_KEYS.has(sort) ? sort : "rank") as SortField,
    dir: p.get("dir") === "asc" ? "asc" : "desc",
    groupBy: group === "group" || group === "market" ? group : "none",
    // Old links used view=table; the grid replaced it.
    view: p.get("view") === "gallery" ? "gallery" : "grid",
    ad: p.get("ad"),
  };
}

/**
 * Write the URL without a server round trip. Next integrates history.replaceState with useSearchParams
 * (docs: linking-and-navigating "Native History API"), so only this client tree re-renders.
 * router.replace is a full navigation, which can go back to the server for this dynamic page
 * (and its DB queries) on every filter click; swap it in here if that is ever wanted.
 */
function writeParams(patch: Record<string, string | null>) {
  const p = new URLSearchParams(window.location.search);
  for (const [k, v] of Object.entries(patch)) {
    if (v == null || v === "") p.delete(k);
    else p.set(k, v);
  }
  const qs = p.toString();
  window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`);
}

export function AdExplorer({ ads, slug }: { ads: AdView[]; slug: string }) {
  return (
    <Suspense fallback={<ExplorerSkeleton />}>
      <Explorer ads={ads} slug={slug} />
    </Suspense>
  );
}

function Explorer({ ads, slug }: { ads: AdView[]; slug: string }) {
  const params = useSearchParams();
  const s = useMemo(() => parse(new URLSearchParams(params.toString())), [params]);
  const filters: Filters = useMemo(
    () => ({ groups: s.groups, markets: s.markets, platforms: s.platforms, shapes: s.shapes }),
    [s.groups, s.markets, s.platforms, s.shapes],
  );
  const [rowHeight, setRowHeight] = useState<RowHeight>("short");
  const [query, setQuery] = useState(s.q);

  const set = useCallback((patch: Record<string, string | null>) => writeParams(patch), []);
  const toggle = (key: "g" | "m" | "p" | "shape", current: string[], value: string) => {
    const next = current.includes(value) ? current.filter((x) => x !== value) : [...current, value];
    set({ [key]: next.join(",") || null });
  };
  const open = useCallback((adId: string) => set({ ad: adId }), [set]);
  const setSort = useCallback(
    (sort: SortField, dir: "asc" | "desc") => set({ sort: sort === "rank" ? null : sort, dir: dir === "desc" ? null : dir }),
    [set],
  );
  // Header click: descending, then ascending, then back to rank.
  const onHeaderSort = useCallback(
    (key: ColumnKey) => (s.sort !== key ? setSort(key, "desc") : s.dir === "desc" ? setSort(key, "asc") : setSort("rank", "desc")),
    [s.sort, s.dir, setSort],
  );

  const searched = useMemo(() => searchAds(ads, s.q), [ads, s.q]);
  const visible = useMemo(() => {
    const f = filterAds(searched, filters);
    return s.sort === "rank" ? sortAds(f, "rank", s.dir) : sortByColumn(f, s.sort, s.dir);
  }, [searched, filters, s.sort, s.dir]);
  const selected = s.ad ? ads.find((a) => a.adId === s.ad) ?? null : null;

  const markets = useMemo(() => tally(ads.map((a) => a.marketName)).map((x) => x.key), [ads]);
  const platforms = useMemo(() => tally(ads.flatMap((a) => a.platforms)).map((x) => x.key), [ads]);
  const shapes = useMemo(() => SHAPES.filter((sh) => ads.some((a) => shapeOf(a.width, a.height) === sh.key)), [ads]);

  const sections: Section[] = useMemo(() => {
    if (s.groupBy === "group") {
      return GROUPS.map((g) => ({
        key: g.key,
        header: (
          <span className="inline-flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: g.tone }} aria-hidden />
            {g.title}
            <span className="hidden text-xs font-normal text-[var(--muted)] md:inline">{g.sub}</span>
          </span>
        ),
        ads: visible.filter((a) => a.group === g.key),
      })).filter((x) => x.ads.length);
    }
    if (s.groupBy === "market") {
      return markets.map((m) => ({
        key: m,
        header: <span className="inline-flex items-center gap-1.5"><span className="flag" aria-hidden>{flagOf(m)}</span>{m}</span>,
        ads: visible.filter((a) => a.marketName === m),
      })).filter((x) => x.ads.length);
    }
    return [{ key: "all", header: null, ads: visible }];
  }, [visible, s.groupBy, markets]);

  const filterCount = s.groups.length + s.markets.length + s.platforms.length + s.shapes.length;
  const active = filterCount > 0 || s.sort !== "rank" || s.dir !== "desc" || s.groupBy !== "none" || !!s.q;
  const clear = () => {
    setQuery("");
    set(Object.fromEntries(RESET_PARAMS.map((k) => [k, null])));
  };
  const sortMeta = SORTS.find((x) => x.key === s.sort) ?? SORTS[0];

  // Popovers: one open at a time; outside click or Escape closes.
  const [menu, setMenu] = useState<"filter" | "sort" | "group" | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const down = (e: PointerEvent) => {
      if (bar.current && !bar.current.contains(e.target as Node)) setMenu(null);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(null);
    };
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("keydown", key);
    };
  }, [menu]);
  const flip = (m: "filter" | "sort" | "group") => setMenu((cur) => (cur === m ? null : m));

  // Facet counts: each facet counts ads that match the search and every other active filter.
  const facet = useCallback(
    (drop: keyof Filters, pick: (a: AdView) => string[]) => {
      const m = new Map<string, number>();
      for (const a of filterAds(searched, { ...filters, [drop]: [] })) for (const k of pick(a)) m.set(k, (m.get(k) ?? 0) + 1);
      return m;
    },
    [searched, filters],
  );
  const counts = useMemo(
    () =>
      menu === "filter"
        ? {
            group: facet("groups", (a) => [a.group]),
            market: facet("markets", (a) => [a.marketName]),
            platform: facet("platforms", (a) => a.platforms),
            shape: facet("shapes", (a) => [shapeOf(a.width, a.height)]),
          }
        : null,
    [menu, facet],
  );

  return (
    <section aria-label="Scouted ads">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-[var(--ink)] md:text-3xl">Scouted ads</h2>
          <p className="mt-1 text-sm text-[var(--muted)]">Every ad found for this campaign. Hover to play, click to open it and remake it.</p>
        </div>
      </div>

      {/* Toolbar: view tabs, then Filter / Sort / Group, row height and search (Airtable-style) */}
      <div className="sticky top-[53px] z-30 -mx-1 px-1 pb-3 pt-2">
        <div ref={bar} className="flex flex-wrap items-center gap-1.5 rounded-[calc(var(--radius)-6px)] border border-[var(--line)] bg-[var(--surface)]/95 p-1.5 shadow-[var(--shadow)] backdrop-blur-xl">
          <div role="tablist" aria-label="View" className="flex items-center gap-0.5 rounded-xl bg-[var(--canvas)] p-0.5">
            {([["grid", "Grid", <TableIcon key="i" />], ["gallery", "Gallery", <GalleryIcon key="i" />]] as const).map(([key, label, icon]) => (
              <button key={key} type="button" role="tab" aria-selected={s.view === key}
                onClick={() => set({ view: key === "grid" ? null : key })}
                className={`inline-flex items-center gap-1.5 rounded-[10px] px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                  s.view === key ? "bg-[var(--surface)] text-[var(--ink)] shadow-sm ring-1 ring-[var(--line)]" : "text-[var(--muted)] hover:text-[var(--ink)]"
                }`}>
                {icon}{label}
              </button>
            ))}
          </div>

          <span className="mx-1 h-5 w-px bg-[var(--line)]" aria-hidden />

          <Menu label={filterCount ? `Filtered by ${filterCount}` : "Filter"} icon={<FilterIcon />} active={filterCount > 0}
            open={menu === "filter"} onToggle={() => flip("filter")} tone="#e9f8c0">
            <div className="flex w-[min(92vw,460px)] flex-col gap-3">
              <FacetRow title="List">
                {GROUPS.map((g) => (
                  <Chip key={g.key} active={s.groups.includes(g.key)} onClick={() => toggle("g", s.groups, g.key)} count={counts?.group.get(g.key) ?? 0}>
                    <span className="h-2 w-2 rounded-full" style={{ background: g.tone }} aria-hidden />{g.short}
                  </Chip>
                ))}
              </FacetRow>
              <FacetRow title="Market">
                {markets.map((m) => (
                  <Chip key={m} active={s.markets.includes(m)} onClick={() => toggle("m", s.markets, m)} count={counts?.market.get(m) ?? 0}>
                    <span aria-hidden>{flagOf(m)}</span>{m}
                  </Chip>
                ))}
              </FacetRow>
              {platforms.length > 0 && (
                <FacetRow title="Placement">
                  {platforms.map((p) => (
                    <Chip key={p} active={s.platforms.includes(p)} onClick={() => toggle("p", s.platforms, p)} count={counts?.platform.get(p) ?? 0}>
                      <PlatformIcons platforms={[p]} size={12} />{PLATFORM_NAMES[p] ?? p}
                    </Chip>
                  ))}
                </FacetRow>
              )}
              {shapes.length > 1 && (
                <FacetRow title="Shape">
                  {shapes.map((sh) => (
                    <Chip key={sh.key} active={s.shapes.includes(sh.key)} onClick={() => toggle("shape", s.shapes, sh.key)} count={counts?.shape.get(sh.key) ?? 0}>
                      <ShapeIcon shape={sh.key} />{sh.label}
                    </Chip>
                  ))}
                </FacetRow>
              )}
              {filterCount > 0 && (
                <button type="button" onClick={() => set({ g: null, m: null, p: null, shape: null })}
                  className="self-start text-xs font-semibold text-[var(--ink)] underline underline-offset-2">
                  Clear filters
                </button>
              )}
            </div>
          </Menu>

          <Menu label={s.sort !== "rank" || s.dir !== "desc" ? `Sorted: ${sortMeta.label}` : "Sort"} icon={<SortIcon />}
            active={s.sort !== "rank" || s.dir !== "desc"} open={menu === "sort"} onToggle={() => flip("sort")} tone="#fde8dc">
            <div className="flex w-64 flex-col gap-3">
              <label className="flex flex-col gap-1 text-xs font-medium text-[var(--muted)]">
                Field
                <select value={s.sort} onChange={(e) => setSort(e.target.value as SortField, s.dir)}
                  className="rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1.5 text-sm text-[var(--ink)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]">
                  {SORTS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                </select>
              </label>
              <div role="radiogroup" aria-label="Direction" className="grid grid-cols-2 gap-1 rounded-lg bg-[var(--canvas)] p-0.5">
                {(["desc", "asc"] as const).map((d) => (
                  <button key={d} type="button" role="radio" aria-checked={s.dir === d} onClick={() => setSort(s.sort, d)}
                    className={`rounded-md px-2 py-1.5 text-xs font-semibold ${s.dir === d ? "bg-[var(--surface)] text-[var(--ink)] shadow-sm ring-1 ring-[var(--line)]" : "text-[var(--muted)] hover:text-[var(--ink)]"}`}>
                    {d === "desc" ? sortMeta.desc : sortMeta.asc}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-[var(--muted)]">Empty values always go last. You can also click a column header in the grid.</p>
            </div>
          </Menu>

          <Menu label={s.groupBy !== "none" ? `Grouped by ${s.groupBy === "group" ? "list" : "market"}` : "Group"} icon={<GroupIcon />}
            active={s.groupBy !== "none"} open={menu === "group"} onToggle={() => flip("group")} tone="#ece4fd">
            <div role="radiogroup" aria-label="Group by" className="flex w-48 flex-col gap-0.5">
              {GROUP_BYS.map((o) => (
                <button key={o.key} type="button" role="radio" aria-checked={s.groupBy === o.key}
                  onClick={() => { set({ group: o.key === "none" ? null : o.key }); setMenu(null); }}
                  className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-[var(--canvas)] ${s.groupBy === o.key ? "font-semibold text-[var(--ink)]" : "text-[var(--ink)]/80"}`}>
                  {o.label}
                  {s.groupBy === o.key && <span aria-hidden>✓</span>}
                </button>
              ))}
            </div>
          </Menu>

          {s.view === "grid" && (
            <button type="button" onClick={() => setRowHeight((h) => (h === "short" ? "tall" : "short"))}
              aria-pressed={rowHeight === "tall"} title="Row height"
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--ink)]/80 hover:bg-[var(--canvas)] hover:text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]">
              <RowHeightIcon tall={rowHeight === "tall"} />
              <span className="hidden sm:inline">{rowHeight === "tall" ? "Tall rows" : "Short rows"}</span>
            </button>
          )}

          <div className="ml-auto flex items-center gap-2">
            {active && (
              <button type="button" onClick={clear}
                className="whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)] underline-offset-2 hover:bg-[var(--canvas)] hover:underline">
                Reset
              </button>
            )}
            <label className="relative flex items-center">
              <span className="sr-only">Search ads</span>
              <svg viewBox="0 0 16 16" className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--muted)]" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
                <circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 3 3" />
              </svg>
              <input
                type="search"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  set({ q: e.target.value.trim() ? e.target.value : null });
                }}
                placeholder="Search advertiser, text, words…"
                className="w-44 rounded-lg border border-[var(--line)] bg-[var(--canvas)] py-1.5 pl-8 pr-2.5 text-xs text-[var(--ink)] outline-none transition-[width] placeholder:text-[var(--muted)] focus:w-60 focus:border-[var(--ink)]/30 focus:bg-[var(--surface)]"
              />
            </label>
          </div>
        </div>
      </div>

      {/* Results */}
      {visible.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-[var(--radius)] border border-dashed border-[var(--line)] bg-[var(--surface)] px-6 py-20 text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-[var(--canvas)] text-2xl" aria-hidden>🔎</div>
          <h3 className="text-lg font-semibold tracking-tight">No ads match</h3>
          <p className="mt-1 max-w-sm text-sm text-[var(--muted)]">Try a shorter search or fewer filters, or reset to see all {ads.length} ads.</p>
          <button type="button" onClick={clear}
            className="mt-5 rounded-full bg-[var(--accent)] px-5 py-2 text-sm font-semibold text-[var(--accent-ink)] transition hover:brightness-95">
            Reset view
          </button>
        </div>
      ) : s.view === "grid" ? (
        <AdTable sections={sections} total={visible.length} slug={slug} onOpen={open} sort={{ key: s.sort, dir: s.dir }} onSort={onHeaderSort} rowHeight={rowHeight} />
      ) : (
        <div className="flex flex-col gap-10">
          {sections.map((sec) => (
            <section key={sec.key} aria-label={sec.key === "all" ? "All ads" : sec.key}>
              {sec.header != null && (
                <header className="mb-4 flex items-center gap-2.5 text-lg font-semibold tracking-tight text-[var(--ink)]">
                  {sec.header}
                  <span className="rounded-full bg-[var(--surface)] px-2 py-0.5 text-xs font-semibold tabular-nums text-[var(--muted)] ring-1 ring-[var(--line)]">{sec.ads.length}</span>
                </header>
              )}
              <TileGrid ads={sec.ads} onOpen={open} />
            </section>
          ))}
          <p className="text-xs text-[var(--muted)]" aria-live="polite">
            <b className="font-semibold tabular-nums text-[var(--ink)]">{visible.length}</b> {visible.length === 1 ? "record" : "records"}
          </p>
        </div>
      )}

      {selected && <AdDrawer ad={selected} slug={slug} onClose={() => set({ ad: null })} />}
    </section>
  );
}

function TileGrid({ ads, onOpen }: { ads: AdView[]; onOpen: (adId: string) => void }) {
  return (
    <div className="grid grid-cols-2 items-start gap-3 sm:gap-4 md:grid-cols-[repeat(auto-fill,minmax(220px,1fr))] xl:grid-cols-[repeat(auto-fill,minmax(240px,1fr))]">
      {ads.map((a) => (
        <div key={a.adId} className={shapeOf(a.width, a.height) === "landscape" ? "col-span-2" : undefined}>
          <AdTile ad={a} onOpen={onOpen} />
        </div>
      ))}
    </div>
  );
}

function Menu({ label, icon, active, open, onToggle, tone, children }: {
  label: string; icon: ReactNode; active: boolean; open: boolean; onToggle: () => void; tone: string; children: ReactNode;
}) {
  return (
    <div className="relative">
      <button type="button" onClick={onToggle} aria-expanded={open} aria-haspopup="dialog"
        className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
          active ? "text-[var(--ink)]" : "text-[var(--ink)]/80 hover:bg-[var(--canvas)] hover:text-[var(--ink)]"
        }`}
        style={active ? { background: tone } : undefined}>
        {icon}{label}
      </button>
      {open && (
        <div role="dialog" aria-label={label}
          className="absolute left-0 top-full z-40 mt-1.5 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-3.5 shadow-[var(--shadow-lift)]">
          {children}
        </div>
      )}
    </div>
  );
}

function FacetRow({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <p className="eyebrow mb-1.5">{title}</p>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

function Chip({ active, onClick, count, children }: { active: boolean; onClick: () => void; count?: number; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      disabled={!active && count === 0}
      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium transition ${
        active
          ? "border-[var(--ink)] bg-[var(--ink)] text-white"
          : "border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--ink)]/30 hover:bg-[var(--canvas)]"
      } disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-1`}
    >
      {children}
      {count != null && <span className={`text-[10px] tabular-nums ${active ? "text-white/60" : "text-[var(--muted)]"}`}>{count}</span>}
    </button>
  );
}

const ico = "h-3.5 w-3.5 shrink-0";
const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" } as const;

const TableIcon = () => (
  <svg viewBox="0 0 16 16" className={ico} aria-hidden {...stroke}>
    <rect x="2" y="2.5" width="12" height="11" rx="1.5" /><path d="M2 6h12M2 9.5h12M6 6v7.5" />
  </svg>
);
const GalleryIcon = () => (
  <svg viewBox="0 0 16 16" className={ico} aria-hidden {...stroke}>
    <rect x="2" y="2.5" width="5" height="11" rx="1.2" /><rect x="9" y="2.5" width="5" height="11" rx="1.2" />
  </svg>
);
const FilterIcon = () => (
  <svg viewBox="0 0 16 16" className={ico} aria-hidden {...stroke}><path d="M2.5 4h11M4.5 8h7M6.5 12h3" /></svg>
);
const SortIcon = () => (
  <svg viewBox="0 0 16 16" className={ico} aria-hidden {...stroke}><path d="M5 3v10M2.5 10.5 5 13l2.5-2.5M11 13V3M8.5 5.5 11 3l2.5 2.5" /></svg>
);
const GroupIcon = () => (
  <svg viewBox="0 0 16 16" className={ico} aria-hidden {...stroke}><rect x="2" y="2.5" width="12" height="4" rx="1" /><path d="M4 9.5h10M4 12.5h10M2 9.5v3" /></svg>
);
const RowHeightIcon = ({ tall }: { tall: boolean }) => (
  <svg viewBox="0 0 16 16" className={ico} aria-hidden {...stroke}>
    {tall ? <path d="M2.5 3h11M2.5 8h11M2.5 13h11" /> : <path d="M2.5 3h11M2.5 5.5h11M2.5 8h11M2.5 10.5h11M2.5 13h11" />}
  </svg>
);

function ExplorerSkeleton() {
  return (
    <div aria-busy className="animate-pulse">
      <div className="mb-4 h-12 rounded-[var(--radius)] bg-[var(--surface)] shadow-[var(--shadow)]" />
      <div className="flex flex-col gap-px overflow-hidden rounded-[calc(var(--radius)-6px)] border border-[var(--line)] bg-[var(--line)]">
        {Array.from({ length: 10 }, (_, i) => (
          <div key={i} className="h-12 bg-[var(--surface)]" />
        ))}
      </div>
    </div>
  );
}
