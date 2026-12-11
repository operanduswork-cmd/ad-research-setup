"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { FILTERS, mmss, type Tone, type WizardState } from "@/lib/wizard";
import { FramePoster } from "../../campaigns/[slug]/_components/FramePoster";
import { playVideo, stopVideo } from "../../campaigns/[slug]/_components/hoverPlay";
import { MixStrip, PANEL, StatusPill } from "./bits";

export type WizardCardData = {
  id: number;
  /** filter key (stalled shares "failed") */
  filter: WizardState;
  statusText: string;
  tone: Tone;
  active: boolean;
  page: string;
  campaign: string;
  campaignName: string;
  brand: string | null;
  /** /f/ URLs */
  strip: string | null;
  video: string | null;
  firstFrame: string | null;
  finalVideo: string | null;
  aspect: string;
  shotCount: number | null;
  /** seconds, when the breakdown knows it */
  duration: number | null;
  /** screen time by label, largest first */
  mix: { label: string; ratio: number }[];
  step: string | null;
  created: string;
};

function WizardCard({ c }: { c: WizardCardData }) {
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  // Hover plays the finished video when there is one, else the scouted ad.
  const hoverSrc = c.finalVideo ?? c.video;
  const start = () => playVideo(video.current);
  const stop = () => {
    stopVideo(video.current);
    setPlaying(false);
  };

  return (
    <Link
      href={`/wizard/${c.id}`}
      onPointerEnter={start}
      onPointerLeave={stop}
      onFocus={start}
      onBlur={stop}
      className={`group flex flex-col overflow-hidden ${PANEL} outline-none transition-colors hover:border-[rgba(12,12,13,.2)] focus-visible:border-[var(--ink)] focus-visible:ring-2 focus-visible:ring-[var(--ink)]`}
    >
      <div className={`relative w-full overflow-hidden bg-[#e4e2dc] ${c.aspect}`}>
        {c.firstFrame ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={c.firstFrame} alt="" className="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <FramePoster strip={c.strip} alt="" />
        )}
        {hoverSrc && (
          <video
            ref={video}
            data-src={hoverSrc}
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
        <span className="absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-2.5">
          <StatusPill text={c.statusText} tone={c.tone} active={c.active} className="border-transparent" />
          {c.finalVideo && (
            <span className="inline-flex h-6 items-center rounded-full bg-white/90 px-2.5 text-[12px] font-medium leading-none text-[var(--ink)] backdrop-blur">
              Your video
            </span>
          )}
        </span>
      </div>
      <div className="flex flex-1 flex-col px-4 pb-4 pt-3">
        <span className="truncate text-sm font-semibold leading-5 text-[var(--ink)]" title={c.page}>{c.page}</span>
        <span className="truncate text-[13px] leading-[18px] text-[var(--muted)]">
          {c.campaignName}{c.brand && <> · for {c.brand}</>}
        </span>
        <div className="mt-3 flex flex-col gap-2 text-[13px] leading-[18px]">
          {c.shotCount != null ? (
            <>
              <span className="tabular-nums text-[var(--ink)]">
                {c.shotCount} shots{c.duration ? <span className="text-[var(--muted)]"> · {mmss(c.duration)}</span> : null}
              </span>
              <MixStrip mix={c.mix} />
            </>
          ) : (
            <span className="line-clamp-2 text-[var(--muted)]">{c.active ? c.step ?? "Working…" : "Not broken down yet"}</span>
          )}
        </div>
        <span className="mt-auto pt-3 text-[12px] leading-4 tabular-nums text-[var(--muted)]">Added {c.created}</span>
      </div>
    </Link>
  );
}

/** The Ad Wizard grid with status filter tabs (client-side, so the page needs no search params). */
export function WizardList({ cards }: { cards: WizardCardData[] }) {
  const [filter, setFilter] = useState<WizardState | null>(null);
  const counts = new Map<WizardState, number>();
  for (const c of cards) counts.set(c.filter, (counts.get(c.filter) ?? 0) + 1);
  const shown = filter ? cards.filter((c) => c.filter === filter) : cards;
  const tab = (on: boolean) =>
    `-mb-px inline-flex h-10 shrink-0 items-center gap-1.5 border-b-2 text-sm font-medium transition-colors ${
      on ? "border-[var(--ink)] text-[var(--ink)]" : "border-transparent text-[var(--muted)] hover:text-[var(--ink)]"
    }`;

  return (
    <>
      <div className="no-scrollbar mb-6 flex gap-6 overflow-x-auto border-b border-[var(--line)]" role="group" aria-label="Filter by status">
        <button type="button" className={tab(filter === null)} aria-pressed={filter === null} onClick={() => setFilter(null)}>
          All <span className="font-normal tabular-nums text-[var(--muted)]">{cards.length}</span>
        </button>
        {FILTERS.filter((f) => counts.get(f.key)).map((f) => (
          <button key={f.key} type="button" className={tab(filter === f.key)} aria-pressed={filter === f.key} onClick={() => setFilter(filter === f.key ? null : f.key)}>
            {f.label} <span className="font-normal tabular-nums text-[var(--muted)]">{counts.get(f.key)}</span>
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 items-start gap-4 sm:grid-cols-3 lg:grid-cols-4 lg:gap-5 xl:grid-cols-5">
        {shown.map((c) => <WizardCard key={c.id} c={c} />)}
      </div>
    </>
  );
}
