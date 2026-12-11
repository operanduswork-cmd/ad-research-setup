/**
 * Pure helpers for the campaign charts: log scale, ticks, deterministic jitter and fixed-format labels.
 * No Intl or locale formatting, so server and browser always render the same text.
 */

/** Position of `days` on a log scale from 1 to `max`, as 0..1. Days below 1 sit at 1; max ≤ 1 puts everything at 0. */
export function logPos(days: number, max: number): number {
  if (!Number.isFinite(days) || !Number.isFinite(max) || max <= 1) return 0;
  const d = Math.min(Math.max(days, 1), max);
  return Math.log(d) / Math.log(max);
}

/**
 * Ticks for the days strip: 1, 7, 30, 90, 180, 365 below `max`, then `max` itself.
 * A tick closer than `minGap` (0..1 of the axis) to the max tick is dropped so the labels don't collide.
 */
export function logTicks(max: number, minGap = 0.08): number[] {
  if (!Number.isFinite(max) || max <= 1) return [1];
  const top = Math.round(max);
  const base = [1, 7, 30, 90, 180, 365].filter((t) => t < top && logPos(top, max) - logPos(t, max) >= minGap);
  return [...base, top];
}

/** Stable 0..1 value from a string (FNV-1a hash), for jittering dots without randomness. */
export function jitter(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) / 0x100000000;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-11-23 02:14" → "23 Nov 2026". Anything that doesn't start with a yyyy-mm-dd date comes back unchanged. */
export function dateLabel(s: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s.trim());
  if (!m) return s;
  const month = MONTHS[Number(m[2]) - 1];
  return month ? `${Number(m[3])} ${month} ${m[1]}` : s;
}

/** Bin range label with the unit apart: "0–29 d", "365+ d". */
export function binLabel(b: { from: number; to: number | null }): string {
  return b.to == null ? `${b.from}+ d` : `${b.from}–${b.to - 1} d`;
}

/** Cut a name to `n` characters with an ellipsis. */
export function clip(s: string, n: number): string {
  const t = s.trim();
  return t.length > n ? `${t.slice(0, Math.max(1, n - 1)).trimEnd()}…` : t;
}

/** Share as a whole percent; tiny non-zero shares read "<1%". Null when the whole is missing or zero. */
export function pct(part: number | null | undefined, whole: number | null | undefined): string | null {
  if (part == null || !whole) return null;
  const r = Math.min(1, part / whole);
  return r > 0 && r < 0.01 ? "<1%" : `${Math.round(r * 100)}%`;
}
