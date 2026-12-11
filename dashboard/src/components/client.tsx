"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useFormStatus } from "react-dom";

/** While a job is running, re-render the page from the server every few seconds so the card shows the live step. */
export function JobPoller({ every = 8000 }: { every?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, every);
    return () => clearInterval(t);
  }, [router, every]);
  return null;
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700 hover:bg-slate-50"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          setDone(false);
        }
      }}
    >
      {done ? "Copied" : label}
    </button>
  );
}

/** A submit button that shows it's working while its Server Action runs. */
export function SubmitButton({ children, tone = "primary" }: { children: React.ReactNode; tone?: "primary" | "amber" | "plain" }) {
  const { pending } = useFormStatus();
  const tones = {
    primary: "bg-slate-900 text-white hover:bg-slate-700",
    amber: "bg-amber-500 text-white hover:bg-amber-600",
    plain: "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50",
  };
  return (
    <button type="submit" disabled={pending} className={`rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-60 ${tones[tone]}`}>
      {pending ? "Working…" : children}
    </button>
  );
}
