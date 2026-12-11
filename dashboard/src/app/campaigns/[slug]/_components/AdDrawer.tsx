"use client";

import { useEffect, useRef, useState } from "react";
import {
  MARKET_FLAGS, PLATFORM_NAMES, SCORE_NAMES, ctaLabel, groupMeta, runSpan, shapeOf,
  type AdView, compactNum } from "@/lib/adStats";
import { JobArea } from "./JobArea";
import { PlatformIcons } from "./PlatformIcons";

const FRAMES = 9;
const DASH = "—";

const fmtDate = (iso: string | null) =>
  iso
    ? new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
    : DASH;
const fmtNum = (n: number | null) =>
  n == null ? DASH : (n >= 10_000 ? compactNum(n)! : n.toLocaleString("en-GB"));
const fmtSecs = (s: number | null) => {
  if (s == null) return DASH;
  const r = Math.round(s);
  return r < 60 ? `${r}s` : `${Math.floor(r / 60)}:${String(r % 60).padStart(2, "0")}`;
};
const SHAPE_LABEL = { vertical: "Vertical", square: "Square", landscape: "Landscape" } as const;

/** Side panel for one scouted ad: media on the left, run, stats, scores and copy on the right, the Ad Wizard action pinned at the bottom. */
export function AdDrawer({ ad, slug, onClose }: { ad: AdView; slug: string; onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null);

  // Once per open: lock body scroll, focus the panel, give focus back on close.
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    const prevFocus = document.activeElement as HTMLElement | null;
    document.body.style.overflow = "hidden";
    panel.current?.focus();
    return () => {
      document.body.style.overflow = prevOverflow;
      prevFocus?.focus?.();
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50">
      <div
        aria-hidden
        onClick={onClose}
        className="absolute inset-0 bg-[rgba(12,12,13,0.45)] backdrop-blur-[2px] transition-opacity duration-300 starting:opacity-0"
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={`${ad.page}: ad details`}
        tabIndex={-1}
        className="absolute inset-0 flex flex-col overflow-hidden bg-[var(--canvas)] text-[var(--ink)] shadow-[var(--shadow)] outline-none transition-transform duration-300 ease-out starting:translate-x-full md:inset-y-3 md:left-auto md:right-3 md:w-[min(1100px,95vw)] md:rounded-[calc(var(--radius)+8px)]"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-4 top-4 z-10 grid h-10 w-10 place-items-center rounded-full border border-[var(--line)] bg-[var(--surface)] text-lg shadow-sm hover:bg-[var(--canvas)]"
        >
          <span aria-hidden>✕</span>
        </button>
        <DrawerBody key={ad.adId} ad={ad} />
        <footer className="border-t border-[var(--line)] bg-[var(--surface)] px-5 py-4 md:px-7">
          <JobArea slug={slug} ad={ad} />
        </footer>
      </div>
    </div>
  );
}

function DrawerBody({ ad }: { ad: AdView }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="grid gap-6 p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] md:p-7">
        <div className="md:sticky md:top-0 md:self-start">
          <Media ad={ad} />
        </div>
        <div className="flex min-w-0 flex-col gap-5 pt-1 md:pr-10">
          <Header ad={ad} />
          <RunTimeline ad={ad} />
          <StatsGrid ad={ad} />
          <ScoresCard ad={ad} />
          <Insights ad={ad} />
          <Copy ad={ad} />
        </div>
      </div>
    </div>
  );
}

/* ---------- media ---------- */

function Media({ ad }: { ad: AdView }) {
  const [frame, setFrame] = useState(0);
  const video = useRef<HTMLVideoElement>(null);
  const shape = shapeOf(ad.width, ad.height);
  const ratio = ad.width && ad.height ? ad.width / ad.height : shape === "vertical" ? 9 / 16 : shape === "square" ? 1 : 16 / 9;
  const box = { aspectRatio: String(ratio), width: `min(100%, calc(66vh * ${ratio}))` };

  const pick = (i: number) => {
    const f = (i + FRAMES) % FRAMES;
    setFrame(f);
    const v = video.current;
    if (v && Number.isFinite(v.duration) && v.duration > 0) v.currentTime = (f / FRAMES) * v.duration;
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-[var(--radius)] bg-[#111] p-2 shadow-[var(--shadow)]">
        {ad.video ? (
          <video
            ref={video}
            src={ad.video}
            controls
            playsInline
            autoPlay
            muted
            className="mx-auto block rounded-[calc(var(--radius)-6px)] bg-black object-contain"
            style={box}
          />
        ) : (
          <div className="relative mx-auto" style={box}>
            {ad.strip ? (
              <div
                role="img"
                aria-label={`${ad.page} ad, frame ${frame + 1} of ${FRAMES}`}
                className="h-full w-full rounded-[calc(var(--radius)-6px)] bg-black bg-no-repeat"
                style={{ backgroundImage: `url(${ad.strip})`, backgroundSize: "900% 100%", backgroundPosition: `${frame * 12.5}% 0` }}
              />
            ) : (
              <div className="grid h-full w-full place-items-center rounded-[calc(var(--radius)-6px)] bg-neutral-800 text-sm text-neutral-400">
                No preview
              </div>
            )}
            {ad.strip && (
              <>
                <FrameNav dir={-1} onClick={() => pick(frame - 1)} />
                <FrameNav dir={1} onClick={() => pick(frame + 1)} />
                <span className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-medium text-white">
                  {frame + 1} / {FRAMES}
                </span>
              </>
            )}
          </div>
        )}
      </div>
      {ad.strip && (
        <div className="grid grid-cols-9 gap-1.5" role="group" aria-label="Frames">
          {Array.from({ length: FRAMES }, (_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => pick(i)}
              aria-label={`Frame ${i + 1}`}
              aria-pressed={i === frame}
              className={`overflow-hidden rounded-lg bg-black bg-no-repeat ring-offset-2 ring-offset-[var(--canvas)] transition ${
                i === frame ? "ring-2 ring-[var(--ink)]" : "opacity-70 hover:opacity-100"
              }`}
              style={{
                aspectRatio: String(shape === "square" ? 1 : 136 / 240),
                backgroundImage: `url(${ad.strip})`,
                backgroundSize: "900% 100%",
                backgroundPosition: `${i * 12.5}% 0`,
              }}
            />
          ))}
        </div>
      )}
      {!ad.video && (
        <p className="text-center text-xs text-[var(--muted)]">Still frames only: the full video wasn&apos;t saved for this ad.</p>
      )}
    </div>
  );
}

function FrameNav({ dir, onClick }: { dir: -1 | 1; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={dir < 0 ? "Previous frame" : "Next frame"}
      className={`absolute top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-[var(--ink)] shadow hover:bg-white ${
        dir < 0 ? "left-2" : "right-2"
      }`}
    >
      <span aria-hidden>{dir < 0 ? "‹" : "›"}</span>
    </button>
  );
}

/* ---------- right column ---------- */

function Label({ children }: { children: React.ReactNode }) {
  return <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--muted)]">{children}</p>;
}

function Panel({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <section className={`rounded-[var(--radius)] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow)] ${className}`}>{children}</section>;
}

function Header({ ad }: { ad: AdView }) {
  const g = groupMeta(ad.group);
  const flag = MARKET_FLAGS[ad.marketName];
  return (
    <header className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <span
          className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold"
          style={{ background: `${g.tone}1f`, color: g.tone }}
        >
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: g.tone }} />
          {g.title}
        </span>
        <span className="rounded-full border border-[var(--line)] bg-[var(--surface)] px-3 py-1 text-xs font-medium">
          {flag && <span aria-hidden>{flag} </span>}
          {ad.marketName}
        </span>
        <span className="text-xs text-[var(--muted)]">#{ad.rank}</span>
      </div>
      <h2 className="text-3xl font-bold leading-[1.05] tracking-tight md:text-4xl">{ad.page}</h2>
      {ad.service && <p className="text-sm text-[var(--muted)]">{ad.service}</p>}
      {ad.libraryUrl && (
        <a
          href={ad.libraryUrl}
          target="_blank"
          rel="noreferrer"
          className="w-fit text-sm font-medium underline decoration-[var(--line)] underline-offset-4 hover:decoration-[var(--ink)]"
        >
          See it in Meta&apos;s Ad Library ↗
        </a>
      )}
    </header>
  );
}

/** First-of-month dates strictly inside (start, end), thinned to at most ~8 ticks. */
function monthTicks(start: string, end: string): { iso: string; pct: number; label: string }[] {
  const a = Date.parse(start + "T00:00:00Z");
  const b = Date.parse(end + "T00:00:00Z");
  if (!(b > a)) return [];
  const out: { iso: string; pct: number; label: string }[] = [];
  const d = new Date(a);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + 1);
  while (d.getTime() < b) {
    const iso = d.toISOString().slice(0, 10);
    out.push({
      iso,
      pct: ((d.getTime() - a) / (b - a)) * 100,
      label: d.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" }),
    });
    d.setUTCMonth(d.getUTCMonth() + 1);
  }
  const step = Math.ceil(out.length / 8);
  return out.filter((_, i) => i % step === 0);
}

function RunTimeline({ ad }: { ad: AdView }) {
  const span = runSpan(ad.started, ad.days);
  const hot = span.days != null && span.days >= 90;
  const ticks = span.start ? monthTicks(span.start, span.end) : [];
  return (
    <Panel>
      <div className="flex items-end justify-between gap-4">
        <div>
          <Label>Running</Label>
          <p className="mt-1 flex items-baseline gap-2">
            <span className="text-5xl font-bold leading-none tracking-tight tabular-nums">{span.days ?? DASH}</span>
            {span.days != null && <span className="text-lg font-semibold">{span.days === 1 ? "day" : "days"}</span>}
            {hot && (
              <svg viewBox="0 0 24 24" width="26" height="26" role="img" aria-label="Running 90 days or more" className="self-center">
                <title>Running 90+ days</title>
                <path
                  fill="var(--hot)"
                  d="M12 2c.6 3.2-1 5-2.6 6.9C7.8 10.8 6 12.9 6 15.6 6 19.1 8.7 22 12 22s6-2.9 6-6.4c0-2.5-1.2-4.4-2.4-5.8-.2 1.5-.9 2.7-2.1 3.3.4-3.6-.4-8.4-1.5-11.1Z"
                />
              </svg>
            )}
          </p>
          <p className="mt-1 text-xs text-[var(--muted)]">As of scouting ({fmtDate(span.end)}), not today</p>
        </div>
        {hot && <span className="rounded-full bg-[var(--hot)] px-3 py-1 text-xs font-semibold text-white">Long runner</span>}
      </div>
      {span.start && span.days != null && (
        <div className="mt-5">
          <div
            className="relative h-3 rounded-full"
            style={{ background: hot ? "linear-gradient(90deg, var(--accent), var(--hot))" : "var(--accent)" }}
          >
            {ticks.map((t) => (
              <span key={t.iso} className="absolute inset-y-0 w-px bg-white/70" style={{ left: `${t.pct}%` }} />
            ))}
          </div>
          <div className="relative mt-1 h-4 text-[10px] text-[var(--muted)]">
            {ticks.map((t) =>
              t.pct > 8 && t.pct < 92 ? (
                <span key={t.iso} className="absolute -translate-x-1/2" style={{ left: `${t.pct}%` }}>
                  {t.label}
                </span>
              ) : null,
            )}
          </div>
          <div className="flex justify-between text-xs">
            <span>
              <span className="block text-[var(--muted)]">Started</span>
              <span className="font-semibold">{fmtDate(span.start)}</span>
            </span>
            <span className="text-right">
              <span className="block text-[var(--muted)]">Scouted</span>
              <span className="font-semibold">{fmtDate(span.end)}</span>
            </span>
          </div>
        </div>
      )}
    </Panel>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl bg-[var(--canvas)] px-4 py-3">
      <Label>{label}</Label>
      <div className="mt-1 text-lg font-semibold tracking-tight">{children}</div>
    </div>
  );
}

function StatsGrid({ ad }: { ad: AdView }) {
  const shape = ad.width && ad.height ? SHAPE_LABEL[shapeOf(ad.width, ad.height)] : DASH;
  return (
    <Panel>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        <Stat label="Versions">{fmtNum(ad.versions)}</Stat>
        <Stat label="Live ads on the page">{fmtNum(ad.liveAds)}</Stat>
        <Stat label="Page likes">{fmtNum(ad.likes)}</Stat>
        <Stat label="Ad length">{fmtSecs(ad.seconds)}</Stat>
        <Stat label="Shape">{shape}</Stat>
        <Stat label="Button">{ctaLabel(ad.cta) ?? DASH}</Stat>
      </div>
      <div className="mt-4">
        <Label>Placements</Label>
        {ad.platforms.length ? (
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {ad.platforms.map((p) => (
              <li key={p} className="inline-flex items-center gap-1.5 rounded-full border border-[var(--line)] px-3 py-1 text-xs font-medium">
                <PlatformIcons platforms={[p]} size={14} />
                {PLATFORM_NAMES[p] ?? p}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-sm">{DASH}</p>
        )}
      </div>
    </Panel>
  );
}

function Ring({ value }: { value: number | null }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  const v = value == null ? null : Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <div className="relative grid h-24 w-24 shrink-0 place-items-center">
      <svg viewBox="0 0 80 80" className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx="40" cy="40" r={r} fill="none" stroke="var(--canvas)" strokeWidth="8" />
        {v != null && (
          <circle cx="40" cy="40" r={r} fill="none" stroke="var(--accent)" strokeWidth="8" strokeLinecap="round" strokeDasharray={`${(v / 100) * c} ${c}`} />
        )}
      </svg>
      <div className="text-center leading-none">
        <span className="text-2xl font-bold tabular-nums">{v ?? DASH}</span>
        <span className="mt-1 block text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">Overall</span>
      </div>
    </div>
  );
}

function ScoresCard({ ad }: { ad: AdView }) {
  // Ads Claude hasn't watched yet ("unscored") have no scores at all: say so instead of a card of dashes.
  if (ad.score == null && Object.keys(ad.scores).length === 0) {
    return (
      <Panel className="flex items-center gap-4">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-[var(--canvas)] text-lg text-[var(--muted)]" aria-hidden>?</span>
        <div>
          <Label>Not scored yet</Label>
          <p className="mt-1 text-sm text-[var(--ink)]/80">Relevant to the niche, but Claude hasn&apos;t watched and scored this ad yet.</p>
        </div>
      </Panel>
    );
  }
  return (
    <Panel>
      <div className="flex items-start gap-5">
        <Ring value={ad.score} />
        <div className="min-w-0 flex-1">
          <Label>Scores (out of 5)</Label>
          <ul className="mt-2 flex flex-col gap-1.5">
            {SCORE_NAMES.map(({ key, name, invert }) => {
              const v = ad.scores[key];
              const good = v == null ? null : invert ? 5 - v : v;
              const color = good == null ? "transparent" : good >= 4 ? "var(--accent)" : good >= 2.5 ? "var(--ink)" : "var(--hot)";
              return (
                <li key={key} className="grid grid-cols-[minmax(0,8.5rem)_1fr_2rem] items-center gap-2 text-xs">
                  <span className="truncate" title={invert ? `${name}: high is bad` : name}>
                    {name}
                    {invert && <span className="text-[var(--muted)]"> ↓</span>}
                  </span>
                  <span className="h-2 overflow-hidden rounded-full bg-[var(--canvas)]">
                    {v != null && <span className="block h-full rounded-full" style={{ width: `${(v / 5) * 100}%`, background: color }} />}
                  </span>
                  <span className="text-right font-semibold tabular-nums">{v ?? DASH}</span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </Panel>
  );
}

function Insight({ title, text, accent }: { title: string; text: string; accent?: boolean }) {
  return (
    <div
      className={`rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4 ${
        accent ? "border-l-[6px] border-l-[var(--accent)]" : ""
      }`}
    >
      <Label>{title}</Label>
      <p className="mt-1.5 text-sm leading-relaxed">{text}</p>
    </div>
  );
}

function Insights({ ad }: { ad: AdView }) {
  const cards = [
    ad.why && <Insight key="why" title="Why it ranked" text={ad.why} />,
    ad.fitWhy && <Insight key="fit" title="Match to your ad" text={ad.fitWhy} />,
    ad.steal && <Insight key="steal" title="What to take" text={ad.steal} accent />,
    (ad.group === "skipped" || ad.group === "unscored" || (!ad.why && !ad.steal)) && ad.verdict && (
      <Insight key="verdict" title={ad.group === "unscored" ? "Why it was kept" : "Verdict"} text={ad.verdict} />
    ),
  ].filter(Boolean);
  if (!cards.length) return null;
  return <div className="flex flex-col gap-2.5">{cards}</div>;
}

function Copy({ ad }: { ad: AdView }) {
  return (
    <div className="flex flex-col gap-2.5">
      <Fold title="Post text">{ad.body?.trim() || DASH}</Fold>
      <Fold title="Spoken words">{ad.transcript?.trim() || "Nothing spoken (music only)"}</Fold>
    </div>
  );
}

function Fold({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="group rounded-2xl border border-[var(--line)] bg-[var(--surface)] px-4 py-3">
      <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-semibold [&::-webkit-details-marker]:hidden">
        {title}
        <span aria-hidden className="text-[var(--muted)] transition group-open:rotate-180">⌄</span>
      </summary>
      <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-[var(--ink)]/85">{children}</p>
    </details>
  );
}
