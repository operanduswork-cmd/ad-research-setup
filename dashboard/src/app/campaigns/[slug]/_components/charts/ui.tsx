/**
 * Shared pieces for the campaign header, KPI row and charts.
 * New tokens carry hex fallbacks so these render the same before and after globals.css defines them.
 */

/** Small sentence-case label: 12px / 500 / muted, no tracking. Mirrors the `.label` class. */
export const LABEL = "label text-[12px] font-medium leading-4 text-[var(--muted)]";

/** Panel: white, 1px line border, 14px radius, no shadow. */
export const PANEL = "rounded-[var(--panel-radius,14px)] border border-[var(--line)] bg-[var(--surface)]";

/** Grid of cells split by hairlines: the 1px gaps show the rule colour behind the white cells. */
export const RULED_GRID = "grid gap-px overflow-hidden rounded-[var(--panel-radius,14px)] border border-[var(--line)] bg-[var(--rule,#ecebe6)]";

export const INK_2 = "var(--ink-2,#3a3a40)";
export const DATA_1 = "var(--data-1,#2a6fdb)";
export const GRID = "var(--grid,#efeee9)";
