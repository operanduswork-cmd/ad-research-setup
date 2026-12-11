"use client";

import { memo, useCallback, useMemo, useRef, type FocusEvent, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { compactNum, ctaLabel, shapeOf, type AdView, type ColumnKey, type Shape } from "@/lib/adStats";
import { FramePoster } from "./FramePoster";
import { PlatformIcons } from "./PlatformIcons";
import { flagOf, GroupPill, HOT_DAYS, secondsLabel } from "./AdTile";
import { markPaused, markPlaying, playVideo, stopVideo } from "./hoverPlay";
import { WizardMove } from "./WizardMove";

/**
 * Airtable-style grid of every ad: one flat list (or sections when grouped), thin grid lines, a sticky
 * header, frozen first columns, typed column headers and a record count. Click or Enter on a row
 * expands the record (the explorer opens AdDrawer). Handlers are delegated on <tbody>, so 80+ rows
 * carry no per-row state or closures.
 */

export type SortState = { key: "rank" | ColumnKey; dir: "asc" | "desc" };
export type RowHeight = "short" | "tall";
export type Section = { key: string; header: ReactNode; ads: AdView[] };

const DASH = "—";
// Hand-formatted so server and browser agree (ICU versions differ, e.g. en-GB "Sep" vs "Sept").
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmtDate = (iso: string | null) => {
  if (!iso) return null;
  const t = Date.parse(iso.slice(0, 10) + "T00:00:00Z");
  if (!Number.isFinite(t)) return null;
  const d = new Date(t);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};
const SHAPE_LABEL: Record<Shape, string> = { vertical: "Vertical", square: "Square", landscape: "Landscape" };

const Dash = () => <span className="text-[var(--muted)]/50">{DASH}</span>;

/* ---------- column header type icons (Airtable's field-type glyphs, drawn simply) ---------- */

type FieldType = "wizard" | "text" | "longtext" | "number" | "date" | "select" | "multi" | "attachment" | "duration" | "score" | "rownum";

const ICON_PATHS: Record<FieldType, ReactNode> = {
  rownum: <path d="M5 3 4 13M10 3 9 13M2.5 6h10M2 10h10" />,
  wizard: <path d="M3 13 10 6M9 3.5l.6 1.4 1.4.6-1.4.6L9 7.5l-.6-1.4L7 5.5l1.4-.6zM12.5 8.5l.4.9.9.4-.9.4-.4.9-.4-.9-.9-.4.9-.4z" />,
  text: <path d="M3 4h10M8 4v9" />,
  longtext: <path d="M2.5 4h11M2.5 7h11M2.5 10h11M2.5 13h6" />,
  number: <path d="M5 3 4 13M10 3 9 13M2.5 6h10M2 10h10" />,
  date: <><rect x="2.5" y="3.5" width="11" height="10" rx="1.5" /><path d="M2.5 6.5h11M5.5 2v3M10.5 2v3" /></>,
  select: <><circle cx="8" cy="8" r="5.5" /><path d="m5.8 7 2.2 2.2L10.2 7" /></>,
  multi: <><path d="M6 4.5h7.5M6 8h7.5M6 11.5h7.5" /><circle cx="3" cy="4.5" r=".6" fill="currentColor" /><circle cx="3" cy="8" r=".6" fill="currentColor" /><circle cx="3" cy="11.5" r=".6" fill="currentColor" /></>,
  attachment: <><rect x="2.5" y="3" width="11" height="10" rx="1.5" /><path d="m2.5 11 3.5-3.5 3 3 2-2 2.5 2.5" /><circle cx="10.5" cy="6" r="1" /></>,
  duration: <><circle cx="8" cy="8.5" r="5" /><path d="M8 6v2.5l1.8 1.2M6.5 2h3" /></>,
  score: <path d="m8 2.2 1.8 3.7 4 .6-2.9 2.8.7 4-3.6-1.9-3.6 1.9.7-4-2.9-2.8 4-.6z" />,
};

function TypeIcon({ type }: { type: FieldType }) {
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0 opacity-60" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {ICON_PATHS[type]}
    </svg>
  );
}

export function ShapeIcon({ shape }: { shape: Shape }) {
  const [w, h] = shape === "vertical" ? [7, 12] : shape === "square" ? [10, 10] : [13, 7.5];
  return (
    <svg viewBox="0 0 16 16" className="h-3 w-3 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
      <rect x={(16 - w) / 2} y={(16 - h) / 2} width={w} height={h} rx="1.5" />
    </svg>
  );
}

/* ---------- columns ---------- */

type Ctx = { maxDays: number; tall: boolean; slug: string };
type Col = {
  id: string;
  label: string;
  type: FieldType;
  width: number;
  sort?: ColumnKey;
  align?: "right" | "center";
  cell: (a: AdView, ctx: Ctx) => ReactNode;
};

const Pill = ({ children, className = "" }: { children: ReactNode; className?: string }) => (
  <span className={`inline-flex max-w-full items-center gap-1 whitespace-nowrap rounded-full bg-[var(--track)] px-2 py-0.5 text-xs leading-5 text-[var(--ink)] ${className}`}>
    {children}
  </span>
);

const COLUMNS: Col[] = [
  { id: "wizard", label: "Ad Wizard", type: "wizard", width: 150, cell: (a, { slug }) => <WizardMove slug={slug} ad={a} /> },
  { id: "group", label: "List", type: "select", width: 120, cell: (a) => <GroupPill group={a.group} variant="soft" /> },
  {
    id: "market", label: "Market", type: "select", width: 120,
    cell: (a) => <Pill><span className="flag" aria-hidden>{flagOf(a.marketName)}</span>{a.marketName}</Pill>,
  },
  {
    id: "platforms", label: "Placements", type: "multi", width: 150,
    cell: (a) => (a.platforms.length ? <Pill className="text-[var(--muted)]"><PlatformIcons platforms={a.platforms} size={13} /></Pill> : <Dash />),
  },
  {
    id: "days", label: "Days running", type: "number", width: 150, sort: "days",
    cell: (a, { maxDays }) => {
      if (a.days == null) return <Dash />;
      const hot = a.days >= HOT_DAYS;
      return (
        <span className="flex items-center gap-2">
          <span className={`w-8 text-right font-semibold tabular-nums ${hot ? "text-[var(--hot)]" : ""}`}>{a.days}</span>
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--track)]">
            <span className={`block h-full rounded-full ${hot ? "bg-[var(--hot)]" : "bg-[var(--ink)]/35"}`}
              style={{ width: `${maxDays ? Math.max(3, (a.days / maxDays) * 100) : 0}%` }} />
          </span>
        </span>
      );
    },
  },
  { id: "started", label: "Started", type: "date", width: 116, sort: "started", cell: (a) => fmtDate(a.started) ?? <Dash /> },
  { id: "versions", label: "Versions", type: "number", width: 92, sort: "versions", align: "right", cell: (a) => a.versions },
  { id: "live", label: "Live ads", type: "number", width: 88, align: "right", cell: (a) => compactNum(a.liveAds) ?? <Dash /> },
  { id: "likes", label: "Page likes", type: "number", width: 104, sort: "likes", align: "right", cell: (a) => compactNum(a.likes) ?? <Dash /> },
  { id: "length", label: "Length", type: "duration", width: 80, align: "right", cell: (a) => secondsLabel(a.seconds) ?? <Dash /> },
  {
    id: "shape", label: "Shape", type: "select", width: 116,
    cell: (a) => {
      if (!a.width || !a.height) return <Dash />;
      const sh = shapeOf(a.width, a.height);
      return <Pill><ShapeIcon shape={sh} />{SHAPE_LABEL[sh]}</Pill>;
    },
  },
  { id: "cta", label: "Button", type: "select", width: 120, cell: (a) => (ctaLabel(a.cta) ? <Pill>{ctaLabel(a.cta)}</Pill> : <Dash />) },
  {
    id: "score", label: "Score", type: "score", width: 104, sort: "score",
    cell: (a) => {
      if (a.score == null) return <Dash />;
      const v = Math.round(Math.max(0, Math.min(1, a.score)) * 100);
      return (
        <span className="flex items-center gap-2">
          <span className="w-6 text-right font-semibold tabular-nums">{v}</span>
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--track)]">
            <span className="block h-full rounded-full bg-[var(--accent)]" style={{ width: `${v}%` }} />
          </span>
        </span>
      );
    },
  },
  {
    id: "why", label: "Why", type: "longtext", width: 340,
    cell: (a, { tall }) => {
      const t = a.why ?? a.verdict;
      if (!t) return <Dash />;
      return <span title={t} className={`block text-[var(--ink)]/80 ${tall ? "line-clamp-3 whitespace-normal" : "truncate"}`}>{t}</span>;
    },
  },
];

const NUM_W = 52;
const ADV_W = 240;
const THUMB_W = { short: 64, tall: 116 } as const;
const ROW_H = { short: 48, tall: 104 } as const;

/* ---------- grid ---------- */

export function AdTable({ sections, total, slug, onOpen, sort, onSort, rowHeight }: {
  sections: Section[];
  total: number;
  slug: string;
  onOpen: (adId: string) => void;
  sort: SortState;
  onSort: (key: ColumnKey) => void;
  rowHeight: RowHeight;
}) {
  const tall = rowHeight === "tall";
  const thumbW = THUMB_W[rowHeight];
  const all = useMemo(() => sections.flatMap((s) => s.ads), [sections]);
  const ctx: Ctx = useMemo(() => ({ maxDays: Math.max(0, ...all.map((a) => a.days ?? 0)), tall, slug }), [all, tall, slug]);
  const width = NUM_W + thumbW + ADV_W + COLUMNS.reduce((s, c) => s + c.width, 0);
  const span = COLUMNS.length + 3;

  // One "currently previewing" video for the whole grid.
  const current = useRef<HTMLVideoElement | null>(null);
  const activate = useCallback((v: HTMLVideoElement | null) => {
    if (current.current && current.current !== v) stopVideo(current.current);
    current.current = v;
    playVideo(v);
  }, []);

  const rowOf = (t: EventTarget | null) => (t instanceof Element ? (t.closest("tr[data-ad]") as HTMLTableRowElement | null) : null);

  const onClick = (e: MouseEvent<HTMLTableSectionElement>) => {
    const tr = rowOf(e.target);
    if (tr?.dataset.ad) onOpen(tr.dataset.ad);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTableSectionElement>) => {
    const tr = rowOf(e.target);
    if (!tr?.dataset.ad || e.target !== tr) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onOpen(tr.dataset.ad);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const rows = Array.from(e.currentTarget.querySelectorAll<HTMLTableRowElement>("tr[data-ad]"));
      const i = rows.indexOf(tr);
      rows[Math.max(0, Math.min(rows.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))]?.focus();
    }
  };
  const onPointerOver = (e: PointerEvent<HTMLTableSectionElement>) => {
    if (e.pointerType === "touch") return;
    const cell = e.target instanceof Element ? e.target.closest("[data-thumb]") : null;
    activate(cell?.querySelector("video") ?? null);
  };
  // Keyboard focus previews the row; a mouse click focuses the row too, but that just opens the drawer.
  const onFocus = (e: FocusEvent<HTMLTableSectionElement>) => {
    const tr = rowOf(e.target);
    if (tr?.matches(":focus-visible")) activate(tr.querySelector("video"));
  };

  const frozen = "sticky z-10";
  // Row hover/focus colours live on each cell (opaque, so frozen cells cover what scrolls under them).
  const cellBase = "border-b border-r border-[var(--line)] align-middle bg-[var(--surface)] group-hover:bg-[#faf9f5] group-focus-visible:bg-[#f4f9e3]";
  const starts = useMemo(() => sections.reduce<number[]>((acc, s, i) => [...acc, i ? acc[i - 1] + sections[i - 1].ads.length : 0], []), [sections]);

  return (
    <div className="isolate overflow-hidden rounded-[calc(var(--radius)-6px)] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)]">
      <div className="max-h-[calc(100vh-190px)] min-h-[240px] overflow-auto" role="region" aria-label="Ads grid" tabIndex={-1}>
        <table className="table-fixed border-separate border-spacing-0 text-[13px]" style={{ width }}>
          <colgroup>
            <col style={{ width: NUM_W }} />
            <col style={{ width: thumbW }} />
            <col style={{ width: ADV_W }} />
            {COLUMNS.map((c) => <col key={c.id} style={{ width: c.width }} />)}
          </colgroup>
          <thead>
            <tr className="h-9">
              <HeadCell left={0} frozen><span className="sr-only">Row</span><TypeIcon type="rownum" /></HeadCell>
              <HeadCell left={NUM_W} frozen><TypeIcon type="attachment" />Ad</HeadCell>
              <HeadCell left={NUM_W + thumbW} frozen edge><TypeIcon type="text" />Advertiser</HeadCell>
              {COLUMNS.map((c) => (
                <HeadCell key={c.id} align={c.align} sortKey={c.sort} sort={sort} onSort={onSort}>
                  <TypeIcon type={c.type} />{c.label}
                </HeadCell>
              ))}
            </tr>
          </thead>
          <tbody onClick={onClick} onKeyDown={onKeyDown} onPointerOver={onPointerOver} onPointerLeave={() => activate(null)}
            onFocus={onFocus} onBlur={() => activate(null)}>
            {sections.map((sec, i) => (
              <SectionRows key={sec.key} sec={sec} span={span} start={starts[i]}
                ctx={ctx} rowHeight={rowHeight} thumbW={thumbW} frozen={frozen} cellBase={cellBase} />
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between border-t border-[var(--line)] bg-[#faf9f5] px-3 py-2 text-xs text-[var(--muted)]">
        <span aria-live="polite"><b className="font-semibold tabular-nums text-[var(--ink)]">{total}</b> {total === 1 ? "record" : "records"}</span>
        <span className="hidden sm:inline">Hover a thumbnail to play it. Click a row or press Enter to open it. Move sends an ad to the Ad Wizard.</span>
      </div>
    </div>
  );
}

function HeadCell({ children, left, frozen, edge, align, sortKey, sort, onSort }: {
  children: ReactNode; left?: number; frozen?: boolean; edge?: boolean; align?: "right" | "center";
  sortKey?: ColumnKey; sort?: SortState; onSort?: (k: ColumnKey) => void;
}) {
  const dir = sortKey && sort?.key === sortKey ? sort.dir : null;
  const cls = `sticky top-0 ${frozen ? "z-30" : "z-20"} border-b border-r border-[var(--line)] bg-[#f7f6f2] px-2.5 text-left text-xs font-medium text-[var(--muted)] ${
    edge ? "shadow-[4px_0_6px_-4px_rgba(12,12,13,0.18)]" : ""}`;
  const inner = `flex w-full items-center gap-1.5 whitespace-nowrap ${align === "right" ? "justify-end" : align === "center" ? "justify-center" : ""}`;
  return (
    <th scope="col" className={cls} style={frozen ? { left } : undefined}
      aria-sort={sortKey ? (dir === "desc" ? "descending" : dir === "asc" ? "ascending" : "none") : undefined}>
      {sortKey && onSort ? (
        <button type="button" onClick={() => onSort(sortKey)} title="Sort by this field"
          className={`${inner} rounded py-1 hover:text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${dir ? "text-[var(--ink)]" : ""}`}>
          {children}
          <span aria-hidden className={`text-[9px] ${dir ? "opacity-100" : "opacity-25"}`}>{dir === "asc" ? "▲" : "▼"}</span>
        </button>
      ) : (
        <span className={inner}>{children}</span>
      )}
    </th>
  );
}

const SectionRows = memo(function SectionRows({ sec, span, start, ctx, rowHeight, thumbW, frozen, cellBase }: {
  sec: Section; span: number; start: number; ctx: Ctx; rowHeight: RowHeight; thumbW: number; frozen: string; cellBase: string;
}) {
  return (
    <>
      {sec.header != null && (
        <tr className="h-10">
          <td colSpan={span} className="border-b border-[var(--line)] bg-[#f1efe9] p-0">
            <div className="sticky left-0 inline-flex items-center gap-2 px-3 text-sm font-semibold text-[var(--ink)]">
              {sec.header}
              <span className="rounded-full bg-[var(--surface)] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[var(--muted)] ring-1 ring-[var(--line)]">{sec.ads.length}</span>
            </div>
          </td>
        </tr>
      )}
      {sec.ads.map((a, i) => (
        <Row key={a.adId} a={a} n={start + i + 1} ctx={ctx} rowHeight={rowHeight} thumbW={thumbW} frozen={frozen} cellBase={cellBase} />
      ))}
    </>
  );
});

function Row({ a, n, ctx, rowHeight, thumbW, frozen, cellBase }: {
  a: AdView; n: number; ctx: Ctx; rowHeight: RowHeight; thumbW: number; frozen: string; cellBase: string;
}) {
  const h = ROW_H[rowHeight];
  const shape = shapeOf(a.width, a.height);
  const boxH = h - 10;
  const thumbStyle = shape === "landscape"
    ? { width: thumbW - 14, aspectRatio: "16 / 9" }
    : { height: boxH, aspectRatio: shape === "square" ? "1 / 1" : "9 / 16" };
  return (
    <tr
      data-ad={a.adId}
      tabIndex={0}
      aria-label={`${a.page}${a.service ? `, ${a.service}` : ""}. Open record`}
      className="group cursor-pointer outline-none"
      style={{ height: h }}
    >
      <td className={`${cellBase} ${frozen} px-2.5 text-center text-xs tabular-nums text-[var(--muted)] group-focus-visible:shadow-[inset_3px_0_0_var(--ink)]`} style={{ left: 0 }}>
        <span className="group-hover:hidden">{n}</span>
        <span className="hidden text-[var(--ink)] group-hover:inline" aria-hidden>
          <svg viewBox="0 0 16 16" className="mx-auto h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
            <path d="M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9" />
          </svg>
        </span>
      </td>
      <td className={`${cellBase} ${frozen} px-1.5`} style={{ left: NUM_W }} data-thumb>
        <div className="relative mx-auto max-w-full overflow-hidden rounded-md bg-[var(--track)] ring-1 ring-black/5" style={thumbStyle}>
          <FramePoster strip={a.strip} alt="" />
          {a.video && (
            <>
              <video
                data-src={a.video}
                muted
                loop
                playsInline
                preload="none"
                aria-hidden
                tabIndex={-1}
                onPlaying={markPlaying}
                onPause={markPaused}
                className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-0 transition-opacity duration-200 data-[on]:opacity-100"
              />
              <span className="pointer-events-none absolute bottom-0.5 right-0.5 grid h-3.5 w-3.5 place-items-center rounded-full bg-white/90 text-[var(--ink)]" aria-hidden>
                <svg viewBox="0 0 24 24" className="ml-px h-2 w-2" fill="currentColor"><path d="M8 5.5v13l11-6.5z" /></svg>
              </span>
            </>
          )}
        </div>
      </td>
      <td className={`${cellBase} ${frozen} px-2.5 shadow-[4px_0_6px_-4px_rgba(12,12,13,0.18)]`} style={{ left: NUM_W + thumbW }}>
        <div className="truncate font-semibold tracking-tight text-[var(--ink)]">{a.page}</div>
        {a.service && <div className="truncate text-xs text-[var(--muted)]">{a.service}</div>}
      </td>
      {COLUMNS.map((c) => (
        <td key={c.id} className={`${cellBase} overflow-hidden px-2.5 whitespace-nowrap tabular-nums ${c.align === "right" ? "text-right" : c.align === "center" ? "text-center" : ""}`}>
          {c.cell(a, ctx)}
        </td>
      ))}
    </tr>
  );
}
