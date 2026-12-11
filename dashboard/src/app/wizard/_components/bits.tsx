// Small presentational pieces shared by the Ad Wizard list and detail pages (no hooks, so both server and client
// components can use them). Tokens that may not be in globals.css yet carry their hex as a var() fallback.
import { label } from "@/lib/labels";
import { labelColor, TONE_DOT, type Tone } from "@/lib/wizard";

export const PANEL = "rounded-[var(--panel-radius,14px)] border border-[var(--line)] bg-[var(--surface)]";
export const RULE = "border-[var(--rule,#ecebe6)]";
export const DIVIDE = "divide-y divide-[var(--rule,#ecebe6)]";
export const INSET = "bg-[var(--surface-2,#fafaf8)]";
/** Sentence-case 12px label (the shell adds a `.label` class with the same values). */
export const LABEL = "label text-[12px] font-medium leading-4 text-[var(--muted)]";
/** Secondary ghost button: 36px, white, hairline border. */
export const GHOST =
  "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 text-sm font-medium text-[var(--ink)] transition-colors hover:border-[rgba(12,12,13,.2)]";
/** The one primary (lime) button on a view. */
export const PRIMARY =
  "inline-flex h-11 shrink-0 items-center gap-2 rounded-full bg-[var(--accent)] px-6 text-sm font-semibold text-[var(--accent-ink)] transition hover:brightness-95";

/** A 6px dot; lime (live) gets a faint ring so it reads on white. */
export function Dot({ color, live = false, size = 6 }: { color: string; live?: boolean; size?: number }) {
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }} aria-hidden>
      {live && <span className="absolute inline-flex size-full animate-ping rounded-full opacity-70" style={{ background: color }} />}
      <span
        className={`relative inline-flex size-full rounded-full ${live ? "ring-1 ring-[rgba(12,12,13,.18)]" : ""}`}
        style={{ background: color }}
      />
    </span>
  );
}

/** Status: white pill, tone dot, ink text. No shadow. */
export function StatusPill({ text, tone, active = false, className = "" }: { text: string; tone: Tone; active?: boolean; className?: string }) {
  return (
    <span
      className={`inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--line)] bg-white/90 px-2.5 text-[12px] font-medium leading-none text-[var(--ink)] backdrop-blur ${className}`}
    >
      <Dot color={TONE_DOT[tone]} live={active} />
      {text}
    </span>
  );
}

/** How a shot was made: hue dot + name on a soft inset. */
export function LabelChip({ value }: { value?: string | null }) {
  return (
    <span className={`inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-[6px] px-2 text-[12px] font-medium text-[var(--ink)] ${INSET}`}>
      <Dot color={labelColor(value)} />
      {label(value).name}
    </span>
  );
}

/** Thin stacked bar of screen time by label; 2px white gaps between parts. */
export function MixStrip({ mix, height = 4, className = "" }: { mix: { label: string; ratio: number }[]; height?: number; className?: string }) {
  if (!mix.length) return null;
  const title = mix.map((m) => `${label(m.label).name} ${Math.round(m.ratio * 100)}%`).join(" · ");
  return (
    <div className={`flex gap-[2px] overflow-hidden rounded-full ${className}`} style={{ height }} title={title} role="img" aria-label={title}>
      {mix.map((m) => (
        <span key={m.label} className="h-full min-w-[2px]" style={{ width: `${m.ratio * 100}%`, background: labelColor(m.label) }} />
      ))}
    </div>
  );
}

/** Mix bar with a legend: dot, name, share. */
export function MixBar({ mix }: { mix?: { label: string; ratio: number }[] | null }) {
  if (!mix?.length) return null;
  const sorted = [...mix].sort((a, b) => b.ratio - a.ratio);
  return (
    <div>
      <MixStrip mix={sorted} height={6} />
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-[13px] text-[var(--ink)]">
        {sorted.map((m) => (
          <li key={m.label} className="flex items-center gap-1.5">
            <Dot color={labelColor(m.label)} />
            {label(m.label).name}
            <span className="tabular-nums text-[var(--muted)]">{Math.round(m.ratio * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Panel with an optional 14/600 title row (and a right-hand meta slot). */
export function Panel({
  title, meta, children, className = "", bodyClassName, id,
}: { title?: string; meta?: React.ReactNode; children: React.ReactNode; className?: string; bodyClassName?: string; id?: string }) {
  const body = bodyClassName ?? (title ? "px-5 pb-5 pt-4 lg:px-6 lg:pb-6" : "p-5 lg:p-6");
  return (
    <section id={id} className={`${PANEL} ${className}`}>
      {title && (
        <header className="flex items-baseline justify-between gap-3 px-5 pt-5 lg:px-6 lg:pt-6">
          <h3 className="text-sm font-semibold text-[var(--ink)]">{title}</h3>
          {meta && <span className={`${LABEL} tabular-nums`}>{meta}</span>}
        </header>
      )}
      <div className={body}>{children}</div>
    </section>
  );
}

/** Major section: 20/600 heading plus an optional 13px muted line. 48px above. */
export function Section({ title, sub, children, id }: { title: string; sub?: React.ReactNode; children: React.ReactNode; id?: string }) {
  return (
    <section id={id} className="mt-12 scroll-mt-24">
      <div className="mb-5">
        <h2 className="text-[20px] font-semibold leading-[26px] tracking-[-0.015em] text-[var(--ink)]">{title}</h2>
        {sub && <p className="mt-1 max-w-2xl text-[13px] leading-[18px] text-[var(--muted)]">{sub}</p>}
      </div>
      {children}
    </section>
  );
}
