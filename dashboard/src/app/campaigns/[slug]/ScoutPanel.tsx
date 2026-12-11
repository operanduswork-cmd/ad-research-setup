import { CopyButton, SubmitButton } from "@/components/client";
import { retryScout } from "../actions";

const RUNNER = "python -m remaker scout-runner";

type Entry = { t: string; step: string };

const time = (t: string) => {
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(11, 16);
};

function Dot({ tone }: { tone: "wait" | "live" | "bad" | "idle" }) {
  const color = { wait: "bg-[#c9c6bd]", live: "bg-[var(--accent)]", bad: "bg-[var(--hot)]", idle: "bg-[#c9c6bd]" }[tone];
  return (
    <span className="relative flex size-2.5">
      {tone === "live" && <span className={`absolute inline-flex size-full animate-ping rounded-full ${color} opacity-75`} />}
      <span className={`relative inline-flex size-2.5 rounded-full ${color}`} />
    </span>
  );
}

function Timeline({ log }: { log: Entry[] }) {
  if (!log.length) return null;
  const recent = log.slice(-12).reverse();
  return (
    <ol className="mt-6 grid gap-0 border-l border-[var(--line)] pl-5">
      {recent.map((e, i) => (
        <li key={`${e.t}-${i}`} className="relative pb-3 text-sm last:pb-0">
          <span className={`absolute -left-[25px] top-1.5 size-2 rounded-full ${i === 0 ? "bg-[var(--ink)]" : "bg-[var(--line)]"}`} />
          <span className="mr-2 font-mono text-xs tabular-nums text-[var(--muted)]">{time(e.t)}</span>
          <span className={i === 0 ? "text-[var(--ink)]" : "text-[var(--muted)]"}>{e.step}</span>
        </li>
      ))}
    </ol>
  );
}

/** Shown while a dashboard-started scout is queued, running or failed, and when a campaign has no ads yet. */
export function ScoutPanel({
  slug, status, step, error, log,
}: { slug: string; status: string | null; step: string | null; error: string | null; log: Entry[] }) {
  const shell = "rounded-[var(--radius)] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow)] md:p-8";

  if (status === "queued") {
    return (
      <section className={shell}>
        <div className="flex items-center gap-3">
          <Dot tone="wait" />
          <p className="eyebrow">Queued</p>
        </div>
        <h2 className="mt-3 text-2xl font-semibold tracking-[-0.03em]">Waiting for the scout runner</h2>
        <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-[var(--muted)]">
          The campaign is saved. Until the cloud worker is deployed, the laptop&apos;s scout runner picks it up. If it isn&apos;t running, start it in the
          <code className="mx-1 font-mono text-[13px]">rea video</code>folder:
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl bg-[var(--ink)] px-4 py-3">
          <code className="flex-1 font-mono text-sm text-white">{RUNNER}</code>
          <CopyButton text={RUNNER} />
        </div>
        <p className="mt-4 text-sm text-[var(--muted)]">This page updates on its own once the scout starts.</p>
        <Timeline log={log} />
      </section>
    );
  }

  if (status === "running") {
    return (
      <section className={shell}>
        <div className="flex items-center gap-3">
          <Dot tone="live" />
          <p className="eyebrow">Scouting</p>
        </div>
        <h2 className="mt-3 text-2xl font-semibold tracking-[-0.03em] first-letter:uppercase">{step || "Working…"}</h2>
        <p className="mt-2 text-[15px] text-[var(--muted)]">
          A scout takes about 15–25 minutes. The ads appear here when it finishes; this page refreshes by itself.
        </p>
        <Timeline log={log} />
      </section>
    );
  }

  if (status === "failed") {
    return (
      <section className={`${shell} border-[var(--hot)]/30`}>
        <div className="flex items-center gap-3">
          <Dot tone="bad" />
          <p className="eyebrow !text-[var(--hot)]">Scout failed</p>
        </div>
        <h2 className="mt-3 text-2xl font-semibold tracking-[-0.03em]">The scout stopped before it finished</h2>
        {error && (
          <pre className="mt-4 max-h-48 overflow-auto whitespace-pre-wrap rounded-2xl bg-[var(--canvas)] p-4 font-mono text-xs leading-relaxed text-[var(--ink)]">{error}</pre>
        )}
        <form action={retryScout.bind(null, slug)} className="mt-5">
          <SubmitButton>Retry the scout</SubmitButton>
        </form>
        <Timeline log={log} />
      </section>
    );
  }

  return (
    <section className={`${shell} border-dashed text-center`}>
      <div className="flex justify-center"><Dot tone="idle" /></div>
      <h2 className="mt-3 text-xl font-semibold tracking-[-0.02em]">No ads in this campaign yet</h2>
      <p className="mx-auto mt-2 max-w-lg text-sm text-[var(--muted)]">
        {status === "done"
          ? "The scout finished but hasn't sent its ads yet. They appear here after the next sync."
          : "Ads appear here once a scout has run and synced."}
      </p>
    </section>
  );
}
