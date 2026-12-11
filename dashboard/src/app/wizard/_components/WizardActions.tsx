"use client";

import { useFormStatus } from "react-dom";
import { approveJob, makeVideo, retryJob } from "@/app/campaigns/actions";
import { usd, type WizardState } from "@/lib/wizard";
import { Dot, GHOST, PRIMARY } from "./bits";

type Tone = "primary" | "secondary";

const TONES: Record<Tone, string> = { primary: PRIMARY, secondary: GHOST };

/** Disabled + "Working…" while its Server Action runs. Must render inside the <form>. */
function PillSubmit({ children, tone }: { children: React.ReactNode; tone: Tone }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className={`${TONES[tone]} disabled:opacity-60`}
    >
      {pending ? "Working…" : children}
    </button>
  );
}

/**
 * The sticky action bar at the bottom of a wizard page: ready → Make the video / needs_approval → Approve $X /
 * failed or stalled → Retry / working → the live step / done → download and jump to the copy.
 */
export function WizardActions({
  jobId, state, step, error, priceUsd, limit, finalVideo,
}: {
  jobId: number;
  state: WizardState;
  step: string | null;
  error: string | null;
  priceUsd: number | null;
  limit: number;
  finalVideo: string | null;
}) {
  let body: React.ReactNode;
  if (state === "ready") {
    body = (
      <form action={makeVideo.bind(null, jobId)} className="flex w-full flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <p className="max-w-xl text-sm text-[var(--muted)]">
          <b className="font-medium text-[var(--ink)]">Breakdown ready.</b> AI shots are priced first; under your auto-approve
          limit ({usd(limit)}) they run straight away.
        </p>
        <PillSubmit tone="primary">Make the video <span aria-hidden>→</span></PillSubmit>
      </form>
    );
  } else if (state === "needs_approval") {
    body = (
      <form action={approveJob.bind(null, jobId)} className="flex w-full flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <p className="max-w-xl text-sm text-[var(--muted)]">
          The plan is ready. The AI shots cost{" "}
          <b className="font-medium tabular-nums text-[var(--ink)]">{priceUsd != null ? usd(priceUsd) : "more"}</b>, over your {usd(limit)} auto-approve limit.
        </p>
        <PillSubmit tone="primary">{priceUsd != null ? `Approve ${usd(priceUsd)}` : "Approve"}</PillSubmit>
      </form>
    );
  } else if (state === "failed" || state === "stalled") {
    body = (
      <form action={retryJob.bind(null, jobId)} className="flex w-full flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <p className="max-w-2xl text-sm text-[#b42a23]">
          {state === "stalled" ? "The worker stopped reporting progress." : "Stopped:"} {error ?? "no error was recorded."}
          <span className="mt-0.5 block text-[13px] text-[var(--muted)]">Finished steps are kept; only what&apos;s left runs again.</span>
        </p>
        <PillSubmit tone="secondary">Retry</PillSubmit>
      </form>
    );
  } else if (state === "done") {
    body = (
      <div className="flex w-full flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <p className="text-sm text-[var(--muted)]">
          <b className="font-medium text-[var(--ink)]">Your video is ready.</b>
          {priceUsd != null && <> AI shots cost {usd(priceUsd)}.</>}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <a href="#copy" className={GHOST}>
            Copy for the post
          </a>
          {finalVideo && (
            <a href={finalVideo} download className={PRIMARY}>
              Download video <span aria-hidden>↓</span>
            </a>
          )}
        </div>
      </div>
    );
  } else {
    body = (
      <div className="flex w-full items-center gap-3 text-sm">
        <Dot color="var(--accent)" live size={8} />
        <span className="min-w-0 truncate">
          <b className="font-medium">{state === "breaking_down" ? "Breaking down:" : "Making the video:"}</b>{" "}
          <span className="text-[var(--muted)]">{step ?? "queued"}</span>
          {state === "making" && priceUsd != null && <span className="text-[var(--muted)]"> · AI shots {usd(priceUsd)}</span>}
        </span>
      </div>
    );
  }
  return (
    <div className="sticky bottom-4 z-20 mt-8">
      <div className="flex min-h-16 items-center rounded-[var(--panel-radius,14px)] border border-[var(--line)] bg-white/95 px-5 py-3 shadow-[var(--shadow-lift)] backdrop-blur-xl">
        {body}
      </div>
    </div>
  );
}
