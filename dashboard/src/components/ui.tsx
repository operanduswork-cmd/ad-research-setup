import { label } from "@/lib/labels";

/**
 * One hue per shot label (4 hues + neutral; see the data tokens in globals.css).
 * The wizard timeline's labelColor should use the same mapping.
 */
export const LABEL_HUE: Record<string, string> = {
  live_action: "var(--data-3)",
  film_footage: "var(--data-3)",
  ai_video: "var(--data-4)",
  avatar: "var(--data-4)",
  cg_3d: "var(--data-1)",
  code_render: "var(--data-1)",
  anim_2d: "var(--data-1)",
  stop_motion: "var(--data-1)",
  still_motion: "var(--data-2)",
  static_hold: "var(--data-2)",
  screen_capture: "var(--data-other)",
};
export const labelHue = (l?: string | null) => LABEL_HUE[l ?? ""] ?? "var(--data-other)";

/** Shot label: a hue dot and the name in ink, on a quiet inset. */
export function LabelChip({ value }: { value?: string | null }) {
  const l = label(value);
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md bg-[var(--surface-2)] px-2 py-0.5 text-[12px] font-medium leading-4 text-[var(--ink)] shadow-[inset_0_0_0_1px_var(--rule)]">
      <span aria-hidden className="size-1.5 shrink-0 rounded-full" style={{ background: labelHue(value) }} />
      {l.name}
    </span>
  );
}

/** A panel: white, 1px line, no shadow. Group a set of things in it and split the inside with --rule hairlines. */
export function Card({ title, children, className = "" }: { title?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-[var(--panel-radius)] border border-[var(--line)] bg-[var(--surface)] p-5 lg:p-6 ${className}`}>
      {title && <h2 className="mb-4 text-[14px] font-semibold leading-5 text-[var(--ink)]">{title}</h2>}
      {children}
    </section>
  );
}

export function PageTitle({ title, sub, children }: { title: string; sub?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="min-w-0">
        <h1 className="text-[32px] font-semibold leading-[38px] tracking-[-0.025em] text-[var(--ink)]">{title}</h1>
        {sub && <p className="mt-2 max-w-2xl text-[14px] leading-[22px] text-[var(--muted)]">{sub}</p>}
      </div>
      {children}
    </div>
  );
}

export function Loading() {
  return (
    <div
      role="status"
      className="flex items-center gap-3 rounded-[var(--panel-radius)] border border-[var(--line)] bg-[var(--surface)] p-6 text-sm text-[var(--muted)]"
    >
      <span className="relative flex size-2">
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-[var(--accent)] opacity-75" />
        <span className="relative inline-flex size-2 rounded-full bg-[var(--accent)] shadow-[inset_0_0_0_1px_rgba(12,12,13,0.15)]" />
      </span>
      Loading…
    </div>
  );
}

/** How a video splits by shot label: a thin 4px bar, then a dot + name + share legend. */
export function MixBar({ mix }: { mix?: { label: string; ratio: number }[] | null }) {
  if (!mix?.length) return null;
  return (
    <div>
      <div className="flex h-1 gap-[2px] overflow-hidden rounded-full">
        {mix.map((m) => (
          <div
            key={m.label}
            title={`${label(m.label).name}: ${Math.round(m.ratio * 100)}%`}
            style={{ width: `${m.ratio * 100}%`, background: labelHue(m.label) }}
          />
        ))}
      </div>
      <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5 text-[13px] leading-[18px] text-[var(--ink)]">
        {mix.map((m) => (
          <span key={m.label} className="inline-flex items-center gap-1.5">
            <span aria-hidden className="size-1.5 rounded-full" style={{ background: labelHue(m.label) }} />
            {label(m.label).name}
            <span className="tabular-nums text-[var(--muted)]">{Math.round(m.ratio * 100)}%</span>
          </span>
        ))}
      </div>
    </div>
  );
}
