"use client";

import Link from "next/link";
import { useFormStatus } from "react-dom";
import type { AdView, JobView } from "@/lib/adStats";
import { moveToWizard, retryJob } from "../../actions";

type Tone = "lime" | "secondary";

const TONES: Record<Tone, string> = {
  lime: "bg-[var(--accent)] text-[var(--accent-ink)] hover:brightness-95 px-7 py-3.5 text-base",
  secondary: "border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--canvas)] px-6 py-3 text-sm",
};

/** Where an ad stands in the Ad Wizard, for the campaign page (drawer footer, gallery chip, grid column). */
export type WizardState = "none" | "moving" | "in" | "failed";

export function wizardState(job: JobView | null): WizardState {
  if (!job) return "none";
  if (job.status === "failed" || job.stalled) return "failed";
  if (job.mode === "breakdown" && (job.status === "queued" || job.status === "running")) return "moving";
  return "in";
}

export const wizardHref = (job: JobView) => `/wizard/${job.id}`;

/**
 * Same behaviour as SubmitButton in @/components/client (disabled + "Working…" while the Server Action runs),
 * in the light theme's pill style. Must render inside the <form>.
 */
function PillSubmit({ children, tone }: { children: React.ReactNode; tone: Tone }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className={`inline-flex items-center gap-2 rounded-full font-semibold tracking-tight shadow-sm transition disabled:opacity-60 ${TONES[tone]}`}
    >
      {pending ? "Working…" : children}
    </button>
  );
}

export function Pulse() {
  return (
    <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden>
      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--accent)] opacity-75" />
      <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-lime-500" />
    </span>
  );
}

/** One line on where a job in the wizard is, next to the "In Ad Wizard" chip. */
function inWizardNote(job: JobView): string {
  if (job.status === "ready") return "Shot breakdown ready. Choose whether to make the video there.";
  if (job.status === "needs_approval") return "The video plan is waiting for your OK.";
  if (job.status === "done") return "The video is made.";
  return `Making the video: ${job.step ?? job.status}`;
}

/**
 * The Ad Wizard action for one ad: none → Move to Ad Wizard / breakdown queued or running → Moving… /
 * failed or stalled → Retry / anything else → In Ad Wizard + Open.
 */
export function JobArea({ slug, ad }: { slug: string; ad: AdView }) {
  const job = ad.job;
  const state = wizardState(job);

  if (state === "none" || !job) {
    return (
      <form action={moveToWizard.bind(null, slug, ad.adId)} className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <PillSubmit tone="lime">Move to Ad Wizard <span aria-hidden>→</span></PillSubmit>
        <span className="max-w-xs text-xs text-[var(--muted)]">
          Free: we break the ad down shot by shot. You choose whether to make the video later.
        </span>
      </form>
    );
  }

  if (state === "failed") {
    return (
      <div className="flex flex-col gap-2.5 text-sm">
        <p className="text-red-700">{job.stalled ? "The worker stopped reporting progress." : "Stopped:"} {job.error}</p>
        <form action={retryJob.bind(null, job.id)} className="flex flex-wrap items-center gap-3">
          <PillSubmit tone="secondary">Retry</PillSubmit>
          <span className="text-xs text-[var(--muted)]">Finished steps are kept; only what&apos;s left runs again.</span>
        </form>
      </div>
    );
  }

  if (state === "moving") {
    return (
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <Pulse />
        <span className="min-w-0">
          <b>Moving to Ad Wizard…</b> <span className="text-[var(--muted)]">{job.step ?? job.status}</span>
        </span>
        <Link href={wizardHref(job)} className="text-sm font-medium underline underline-offset-2 hover:text-[var(--muted)]">
          Open in Ad Wizard
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <span className="inline-block rounded-full bg-[var(--accent)] px-2.5 py-1 text-xs font-semibold text-[var(--accent-ink)]">In Ad Wizard</span>
      <span className="min-w-0 flex-1 text-[var(--muted)]">{inWizardNote(job)}</span>
      <Link
        href={wizardHref(job)}
        className="rounded-full bg-[var(--ink)] px-6 py-3 font-semibold text-white shadow-sm hover:brightness-110"
      >
        Open in Ad Wizard <span aria-hidden>→</span>
      </Link>
    </div>
  );
}
