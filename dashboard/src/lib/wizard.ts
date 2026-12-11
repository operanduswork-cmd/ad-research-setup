// Pure helpers for the Ad Wizard pages (no React, no DB): status labels, the shot timeline and small formatters.
// Run the tests: npx tsx --test src/lib/wizard.test.ts
import { label } from "./labels";

/** Where one ad is in the wizard. "Move to Ad Wizard" starts at breaking_down; "Make the video" moves it to making. */
export type WizardState = "breaking_down" | "ready" | "making" | "needs_approval" | "done" | "failed" | "stalled";

export type Tone = "lime" | "ink" | "amber" | "green" | "red" | "muted";

export type WizardJob = { mode: string | null; status: string; priceUsd?: number | null; stalled?: boolean | null };

/** Job statuses where a worker is (or should be) doing something: the page re-renders every few seconds. */
const ACTIVE = new Set(["queued", "running", "approved"]);

export function wizardState(job: WizardJob): WizardState {
  if (job.status === "running" && job.stalled) return "stalled";
  switch (job.status) {
    case "ready":
      return "ready";
    case "needs_approval":
      return "needs_approval";
    case "done":
      return "done";
    case "failed":
      return "failed";
    case "approved":
      return "making";
  }
  // queued / running (and anything unknown): old rows have no mode and default to "make".
  return job.mode === "breakdown" ? "breaking_down" : "making";
}

export const STATE_META: Record<WizardState, { label: string; tone: Tone; filter: string }> = {
  breaking_down: { label: "Breaking down…", tone: "lime", filter: "Breaking down" },
  ready: { label: "Breakdown ready", tone: "ink", filter: "Breakdown ready" },
  making: { label: "Making video…", tone: "lime", filter: "Making video" },
  needs_approval: { label: "Needs your OK", tone: "amber", filter: "Needs your OK" },
  done: { label: "Video ready", tone: "green", filter: "Video ready" },
  failed: { label: "Failed", tone: "red", filter: "Failed" },
  stalled: { label: "Stopped reporting", tone: "red", filter: "Failed" },
};

/** Filter chips on the list page, in pipeline order. "stalled" shares the Failed chip. */
export const FILTERS: { key: WizardState; label: string }[] = (
  ["breaking_down", "ready", "making", "needs_approval", "done", "failed"] as WizardState[]
).map((key) => ({ key, label: STATE_META[key].filter }));

/** The filter chip a state belongs to. */
export const filterKey = (s: WizardState): WizardState => (s === "stalled" ? "failed" : s);

/** Pill text, with the AI-shot price on "Needs your OK" when it is known. */
export function statusLabel(job: WizardJob): string {
  const s = wizardState(job);
  if (s === "needs_approval" && job.priceUsd != null) return `Needs your OK ${usd(job.priceUsd)}`;
  return STATE_META[s].label;
}

export const statusTone = (job: WizardJob): Tone => STATE_META[wizardState(job)].tone;

/** Dot colour for a status pill, by tone (the pill itself is white with ink text). Lime only marks live work. */
export const TONE_DOT: Record<Tone, string> = {
  lime: "var(--accent)",
  ink: "var(--ink)",
  amber: "var(--data-2, #d9702a)",
  green: "var(--data-3, #1f9e89)",
  red: "#d0342c",
  muted: "var(--muted)",
};

/** True while the worker should be moving the job on (a stalled run isn't polled). */
export const isActive = (job: { status: string; stalled?: boolean | null }) => ACTIVE.has(job.status) && !job.stalled;

/** A queued job nobody picked up: the dashboard couldn't reach the cloud worker, so the laptop runner has to take it. */
export const isWaitingForRunner = (job: { status: string; step: string | null }) =>
  job.status === "queued" && /waiting/i.test(job.step ?? "");

export const usd = (n: number) => `$${n.toFixed(2)}`;

/** Seconds as m:ss.s ("0:03.2", "1:05.0"). Fixed format, the same on server and client. */
export function clock(s: number | null | undefined): string {
  if (s == null || !Number.isFinite(s)) return "";
  const t = Math.max(0, Math.round(s * 10) / 10);
  const m = Math.floor(t / 60);
  const rest = (t - m * 60).toFixed(1).padStart(4, "0");
  return `${m}:${rest}`;
}

/** An ISO time or Date as "YYYY-MM-DD HH:MM UTC" (never the viewer's locale, so no hydration mismatch). */
export function utc(t: string | Date | null | undefined): string {
  if (!t) return "";
  const iso = typeof t === "string" ? t : t.toISOString();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(iso)) return iso;
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

/** Just the time of day, "HH:MM:SS", from an ISO string (for the job log). */
export const utcTime = (iso: string) => (/T\d{2}:\d{2}:\d{2}/.test(iso) ? iso.slice(11, 19) : iso);

// Four data hues plus a neutral (validated as a set; don't add a fifth). Shared by the timeline, mix bars and chips.
const TEAL = "var(--data-3, #1f9e89)";
const PLUM = "var(--data-4, #7d3c64)";
const BLUE = "var(--data-1, #2a6fdb)";
const ORANGE = "var(--data-2, #d9702a)";
const OTHER = "var(--data-other, #a8a49b)";

/** Colour per shot label, grouped by how the shot was made: filmed, AI, built/animated, still, other. */
export const LABEL_COLORS: Record<string, string> = {
  live_action: TEAL,
  film_footage: TEAL,
  ai_video: PLUM,
  avatar: PLUM,
  cg_3d: BLUE,
  code_render: BLUE,
  anim_2d: BLUE,
  stop_motion: BLUE,
  still_motion: ORANGE,
  static_hold: ORANGE,
  screen_capture: OTHER,
};
export const labelColor = (l?: string | null) => LABEL_COLORS[l ?? ""] ?? OTHER;

export type TimelineShot = { shotId: string; idx: number; start: number; end: number; label: string };
export type Segment = TimelineShot & { left: number; width: number; seconds: number; name: string; color: string };

/**
 * Lay shots on a 0..100% strip. Sorted by start; times are clamped into [0, total]; zero-length shots still get a
 * sliver so they can be seen and hovered. `duration` falls back to the last shot's end.
 */
export function shotTimeline(shots: TimelineShot[], duration?: number | null): { total: number; segments: Segment[] } {
  const sorted = [...shots].filter((s) => Number.isFinite(s.start) && Number.isFinite(s.end)).sort((a, b) => a.start - b.start || a.idx - b.idx);
  const lastEnd = sorted.reduce((m, s) => Math.max(m, s.end, s.start), 0);
  const total = duration && duration > 0 ? Math.max(duration, lastEnd) : lastEnd;
  if (!sorted.length || total <= 0) return { total: Math.max(0, total), segments: [] };
  const MIN = 0.4;
  const segments = sorted.map((s) => {
    const a = Math.min(total, Math.max(0, s.start));
    const b = Math.min(total, Math.max(a, s.end));
    const left = (a / total) * 100;
    const width = Math.min(100 - left, Math.max(MIN, ((b - a) / total) * 100));
    return { ...s, left, width, seconds: b - a, name: label(s.label).name, color: labelColor(s.label) };
  });
  return { total, segments };
}

/** Timeline legend: one entry per label with its total seconds, longest first. */
export function timelineLegend(segments: Pick<Segment, "label" | "name" | "color" | "seconds">[]) {
  const by = new Map<string, { label: string; name: string; color: string; seconds: number }>();
  for (const s of segments) {
    const e = by.get(s.label) ?? { label: s.label, name: s.name, color: s.color, seconds: 0 };
    e.seconds += s.seconds;
    by.set(s.label, e);
  }
  return [...by.values()].sort((a, b) => b.seconds - a.seconds);
}

/** Tick positions (seconds) under the timeline: every 5s, wider steps for long ads so labels never crowd. */
export function timeTicks(total: number): number[] {
  if (!Number.isFinite(total) || total <= 0) return [];
  const step = total <= 60 ? 5 : total <= 120 ? 10 : total <= 300 ? 30 : 60;
  const out: number[] = [];
  for (let t = 0; t <= total + 1e-9; t += step) out.push(t);
  return out;
}

/** Whole seconds as m:ss ("0:05", "1:20"), for tick labels and card lengths. */
export function mmss(s: number | null | undefined): string {
  if (s == null || !Number.isFinite(s)) return "";
  const t = Math.max(0, Math.round(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** An ISO time or Date as "4 Dec 2026" in UTC (fixed, so server and client agree). */
export function utcDay(t: string | Date | null | undefined): string {
  if (!t) return "";
  const iso = typeof t === "string" ? t : t.toISOString();
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1] ?? m[2]} ${m[1]}`;
}

/** Share of screen time per label, when the source_ads row has no mix yet (largest first). */
export function mixFromShots(shots: { start: number; end: number; label: string }[]): { label: string; seconds: number; ratio: number }[] {
  const by = new Map<string, number>();
  for (const s of shots) by.set(s.label, (by.get(s.label) ?? 0) + Math.max(0, s.end - s.start));
  const total = [...by.values()].reduce((a, b) => a + b, 0);
  if (total <= 0) return [];
  return [...by.entries()]
    .map(([l, seconds]) => ({ label: l, seconds, ratio: seconds / total }))
    .sort((a, b) => b.seconds - a.seconds);
}

/** One-line mix summary for cards: "Filmed 60% · AI video 40%". */
export const mixSummary = (mix: { label: string; ratio: number }[] | null | undefined, top = 3) =>
  (mix ?? []).slice().sort((a, b) => b.ratio - a.ratio).slice(0, top)
    .map((m) => `${label(m.label).name} ${Math.round(m.ratio * 100)}%`).join(" · ");

export type ScriptLine = { start: number; end: number; source: string; text: string };
export type Cue = { t0: number; t1: number; kind: string; source: string; text: string | null; skip: boolean };

export const OWNER_PREFIX = /^NEEDS FROM OWNER:?\s*/;

/** The parts of "Copy for the post", each copyable on its own; empty parts are dropped. */
export function postParts(
  description: string | null | undefined,
  script: ScriptLine[] | null | undefined,
  captions: Cue[] | null | undefined,
  needs: string[] | null | undefined,
): { title: string; body: string; lines: string[] | null }[] {
  const onScreen = (captions ?? []).filter((c) => !c.skip && c.text).map((c) => `${clock(c.t0)}–${clock(c.t1)}  ${c.text}`);
  const words = (script ?? []).filter((l) => !OWNER_PREFIX.test(l.text)).map((l) => l.text);
  const todo = [
    ...(needs ?? []),
    ...(script ?? []).filter((l) => OWNER_PREFIX.test(l.text)).map((l) => l.text.replace(OWNER_PREFIX, "")),
  ];
  return [
    { title: "Post description", body: description ?? "", lines: null },
    { title: "On-screen text", body: onScreen.join("\n"), lines: onScreen },
    { title: "Script (new words)", body: words.join("\n"), lines: words },
    { title: "What to do before posting", body: todo.map((n) => `- ${n}`).join("\n"), lines: todo },
  ].filter((p) => p.body.trim());
}

export type PlanShot = {
  id: string; start: number; end: number; label: string; mode?: string; what?: string; role?: string;
  new_lines?: string[]; new_text?: string[]; reference_thumb?: string;
};
export type Plan = { shots: PlanShot[]; music?: { bpm?: number; mood?: string }; caption_style?: string; needs_from_owner?: string[] };

/** Read the generations.plan blob defensively (it is free-form JSON from the pipeline). */
export function readPlan(raw: unknown): Plan | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Record<string, unknown>;
  const shots = Array.isArray(p.shots) ? (p.shots.filter((s) => s && typeof s === "object") as PlanShot[]) : [];
  const music = p.music && typeof p.music === "object" ? (p.music as Plan["music"]) : undefined;
  const needs = Array.isArray(p.needs_from_owner) ? p.needs_from_owner.filter((n): n is string => typeof n === "string") : undefined;
  return {
    shots,
    music,
    caption_style: typeof p.caption_style === "string" ? p.caption_style : undefined,
    needs_from_owner: needs,
  };
}
