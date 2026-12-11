"use client";

import Link from "next/link";
import { useFormStatus } from "react-dom";
import type { SyntheticEvent } from "react";
import type { AdView } from "@/lib/adStats";
import { moveToWizard } from "../../actions";
import { Pulse, wizardHref, wizardState } from "./JobArea";

/** Clicks here act on the cell, not the row: the grid opens the drawer on any click that bubbles up to <tbody>. */
const keep = (e: SyntheticEvent) => e.stopPropagation();

function MoveSubmit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      aria-label={label}
      title="Free: we break the ad down shot by shot"
      className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-3 py-1 text-xs font-semibold text-[var(--accent-ink)] shadow-sm transition hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)] disabled:opacity-60"
    >
      {pending ? "Moving…" : <>Move <span aria-hidden>→</span></>}
    </button>
  );
}

/** The grid's "Ad Wizard" cell: a one-click Move, so several ads can go to the wizard without opening each one. */
export function WizardMove({ slug, ad }: { slug: string; ad: AdView }) {
  const job = ad.job;
  const state = wizardState(job);

  if (state === "none" || !job) {
    return (
      <form action={moveToWizard.bind(null, slug, ad.adId)} onClick={keep} onKeyDown={keep} className="inline-flex">
        <MoveSubmit label={`Move ${ad.page} to Ad Wizard`} />
      </form>
    );
  }

  // Stopped: the row click opens the drawer, which has the error and Retry.
  if (state === "failed") {
    return <span className="text-xs font-semibold text-[var(--hot)]" title={job.error ?? undefined}>Stopped · open to retry</span>;
  }

  const link = "underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded";
  if (state === "moving") {
    return (
      <span className="inline-flex items-center gap-2 text-xs">
        <Pulse />
        <Link href={wizardHref(job)} onClick={keep} onKeyDown={keep} className={`font-medium ${link}`} title={job.step ?? undefined}>
          Moving…
        </Link>
      </span>
    );
  }
  return (
    <Link href={wizardHref(job)} onClick={keep} onKeyDown={keep}
      className={`inline-flex items-center gap-1 rounded-full bg-[var(--track)] px-2.5 py-0.5 text-xs font-semibold text-[var(--ink)] ${link}`}>
      In Ad Wizard <span aria-hidden>→</span>
    </Link>
  );
}
