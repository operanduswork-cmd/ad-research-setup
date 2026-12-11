"use client";

import { useRef, useState, type PointerEvent } from "react";
import { groupMeta, MARKET_FLAGS, shapeOf, type AdView, type Group, type Shape } from "@/lib/adStats";
import { FramePoster, STRIP_FRAMES } from "./FramePoster";
import { PlatformIcons } from "./PlatformIcons";
import { playVideo, stopVideo } from "./hoverPlay";
import { wizardState } from "./JobArea";

export const HOT_DAYS = 90;

export const ASPECT: Record<Shape, string> = { vertical: "aspect-[9/16]", square: "aspect-square", landscape: "aspect-video" };

export const flagOf = (marketName: string) => MARKET_FLAGS[marketName] ?? "🌐";

export const secondsLabel = (s: number | null) =>
  s == null ? null : s >= 60 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}` : `${Math.round(s)}s`;

/** Group name in its tone colour. "solid" sits on media; "soft" sits on white. */
export function GroupPill({ group, variant = "solid" }: { group: Group; variant?: "solid" | "soft" }) {
  const g = groupMeta(group);
  return variant === "solid" ? (
    <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold leading-none text-white shadow-sm" style={{ background: g.tone }}>
      <span className="h-1.5 w-1.5 rounded-full bg-white/80" />
      {g.short}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium leading-none"
      style={{ background: `${g.tone}1a`, color: g.tone }}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: g.tone }} />
      {g.short}
    </span>
  );
}

/** Small circular score (0..1 shown as 0..100). "dark" sits on media; "light" on white. */
export function ScoreRing({ score, size = 34, tone = "dark" }: { score: number | null; size?: number; tone?: "dark" | "light" }) {
  if (score == null) return null;
  const pct = Math.max(0, Math.min(1, score));
  const r = size / 2 - 3;
  const c = 2 * Math.PI * r;
  const dark = tone === "dark";
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }} title={`Score ${Math.round(pct * 100)} of 100`}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill={dark ? "rgba(0,0,0,0.35)" : "none"} stroke={dark ? "rgba(255,255,255,0.22)" : "var(--line)"} strokeWidth={3} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={dark ? "var(--accent)" : "var(--ink)"} strokeWidth={3}
          strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - pct)} />
      </svg>
      <span className={`absolute text-[11px] font-semibold tabular-nums ${dark ? "text-white" : "text-[var(--ink)]"}`}>{Math.round(pct * 100)}</span>
    </span>
  );
}

export function AdTile({ ad, onOpen }: { ad: AdView; onOpen: (adId: string) => void }) {
  const shape = shapeOf(ad.width, ad.height);
  const g = groupMeta(ad.group);
  const video = useRef<HTMLVideoElement>(null);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const hot = ad.days != null && ad.days >= HOT_DAYS;
  const len = secondsLabel(ad.seconds);
  const wizard = wizardState(ad.job);

  // The video has no src until hover/focus, so a page of tiles loads no video bytes up front.
  const start = () => playVideo(video.current);
  const stop = () => {
    stopVideo(video.current);
    setPlaying(false);
    setFrame(0);
  };
  const scrub = (e: PointerEvent<HTMLButtonElement>) => {
    if (ad.video || e.pointerType === "touch") return;
    const box = e.currentTarget.getBoundingClientRect();
    if (!box.width) return;
    const f = Math.floor(((e.clientX - box.left) / box.width) * STRIP_FRAMES);
    setFrame(Math.min(STRIP_FRAMES - 1, Math.max(0, f)));
  };

  const label = [
    ad.page,
    g.title,
    ad.days != null ? `running ${ad.days} days` : null,
    ad.score != null ? `score ${Math.round(ad.score * 100)}` : null,
  ].filter(Boolean).join(", ");

  return (
    <button
      type="button"
      onClick={() => onOpen(ad.adId)}
      onPointerEnter={start}
      onPointerLeave={stop}
      onPointerMove={scrub}
      onFocus={start}
      onBlur={stop}
      aria-label={`${label}. Open details`}
      className={`group relative block w-full overflow-hidden rounded-[var(--radius)] bg-[#e4e2dc] text-left shadow-[var(--shadow)] outline-none ring-offset-2 ring-offset-[var(--canvas)] transition duration-300 ease-out hover:-translate-y-1 hover:shadow-[0_2px_4px_rgba(12,12,13,0.06),0_24px_48px_-16px_rgba(12,12,13,0.32)] focus-visible:ring-4 focus-visible:ring-[var(--accent)] ${ASPECT[shape]}`}
    >
      <FramePoster strip={ad.strip} frame={frame} alt="" className="transition-transform duration-500 group-hover:scale-[1.03]" />

      {ad.video && (
        <video
          ref={video}
          data-src={ad.video}
          muted
          loop
          playsInline
          preload="none"
          aria-hidden
          tabIndex={-1}
          onPlaying={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${playing ? "opacity-100" : "opacity-0"}`}
        />
      )}

      {/* Scrub progress for strip-only ads */}
      {!ad.video && ad.strip && (
        <span className="absolute inset-x-3 top-0 flex gap-0.5 pt-1.5 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden>
          {Array.from({ length: STRIP_FRAMES }, (_, i) => (
            <span key={i} className={`h-0.5 flex-1 rounded-full ${i <= frame ? "bg-white" : "bg-white/35"}`} />
          ))}
        </span>
      )}

      {/* Top row */}
      <span className="absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3">
        <span className="flex flex-col items-start gap-1.5">
          <GroupPill group={ad.group} />
          {wizard === "failed" ? (
            <span className="rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--hot)]">Ad Wizard stopped</span>
          ) : wizard === "moving" ? (
            <span className="rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--ink)]">Moving to Ad Wizard…</span>
          ) : wizard === "in" ? (
            <span className="rounded-full bg-[var(--accent)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--accent-ink)]">In Ad Wizard</span>
          ) : null}
        </span>
        {ad.days != null && (
          <span
            className={`whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold leading-none tabular-nums shadow-sm ${
              hot ? "bg-[var(--hot)] text-white" : "bg-white/90 text-[var(--ink)] backdrop-blur"
            }`}
          >
            {hot && <span aria-hidden>🔥 </span>}
            {ad.days} days
          </span>
        )}
      </span>

      {/* Video badge, hidden while it plays */}
      {ad.video && (
        <span aria-hidden className={`absolute left-1/2 top-1/2 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white/85 text-[var(--ink)] shadow-lg backdrop-blur transition duration-300 ${playing ? "scale-75 opacity-0" : "group-hover:scale-110"}`}>
          <svg viewBox="0 0 24 24" className="ml-0.5 h-4 w-4" fill="currentColor"><path d="M8 5.5v13l11-6.5z" /></svg>
        </span>
      )}

      {/* Bottom info */}
      <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-3 pb-3 pt-12 text-white">
        <span className="flex items-end gap-2">
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold leading-tight tracking-tight">{ad.page}</span>
            <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-white/80">
              <span>{flagOf(ad.marketName)} {ad.marketName}</span>
              <span className="text-white/40">·</span><span>{ad.versions} {ad.versions === 1 ? "version" : "versions"}</span>
              {len && <><span className="text-white/40">·</span><span className="tabular-nums">{len}</span></>}
            </span>
            {ad.platforms.length > 0 && (
              <span className="mt-1.5 flex text-white/85">
                <PlatformIcons platforms={ad.platforms} size={12} />
              </span>
            )}
          </span>
          <ScoreRing score={ad.score} />
        </span>
      </span>
    </button>
  );
}
