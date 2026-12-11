"use client";

import { useState, useTransition } from "react";
import { createScout } from "../actions";
import { COUNTRIES, DEFAULT_MARKETS, defaultMarkets, parseKeywords } from "@/lib/scout";

type Brand = { id: string; name: string; niche: string | null; country: string | null; demo: boolean };

const input =
  "h-11 w-full rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3.5 text-[14px] text-[var(--ink)] outline-none transition-colors placeholder:text-[#a3a3a9] hover:border-[var(--hover-line,rgba(12,12,13,.2))] focus:border-[var(--ink)] focus:ring-1 focus:ring-[var(--ink)]";

/** Brand kits store "UK"; Meta's Ad Library wants ISO codes. */
const toCode = (c: string | null) => {
  const up = (c ?? "").trim().toUpperCase();
  return up === "UK" ? "GB" : COUNTRIES.some((x) => x.code === up) ? up : "GB";
};

function Section({ n, title, sub, children }: { n: number; title: string; sub?: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-[var(--rule)] p-5 first:border-t-0 lg:p-6">
      <div className="mb-5 flex items-baseline gap-3">
        <span className="w-3 shrink-0 font-mono text-[13px] leading-6 text-[var(--muted)]">{n}</span>
        <div>
          <h2 className="text-[16px] font-semibold leading-6 text-[var(--ink)]">{title}</h2>
          {sub && <p className="mt-0.5 text-[13px] leading-[18px] text-[var(--muted)]">{sub}</p>}
        </div>
      </div>
      <div className="grid gap-5 pl-6">{children}</div>
    </section>
  );
}

function Field({ label, hint, htmlFor, children, optional }: { label: string; hint?: React.ReactNode; htmlFor?: string; children: React.ReactNode; optional?: boolean }) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={htmlFor} className="text-[13px] font-medium leading-[18px] text-[var(--ink)]">
        {label}
        {optional && <span className="ml-1.5 font-normal text-[var(--muted)]">optional</span>}
      </label>
      {children}
      {hint && <p className="text-[12px] leading-4 text-[var(--muted)]">{hint}</p>}
    </div>
  );
}

function SelectWrap({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative">
      {children}
      <svg viewBox="0 0 16 16" className="pointer-events-none absolute right-3.5 top-1/2 size-4 -translate-y-1/2 text-[var(--muted)]" aria-hidden>
        <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

function Submit({ pending }: { pending: boolean }) {
  return (
    <button
      type="submit"
      disabled={pending}
      className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-6 text-[14px] font-semibold text-[var(--accent-ink)] shadow-[inset_0_0_0_1px_rgba(12,12,13,0.08)] transition hover:brightness-95 disabled:opacity-60"
    >
      {pending ? "Saving…" : "Start scouting"}
      {!pending && (
        <svg viewBox="0 0 16 16" className="size-4" aria-hidden>
          <path d="M3 8h9M8.5 4.5 12 8l-3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </button>
  );
}

const AD_FIELDS: { key: string; label: string; placeholder: string; wide?: boolean }[] = [
  { key: "offer", label: "Offer", placeholder: "first clean free for new office contracts", wide: true },
  { key: "offer_style", label: "Offer style", placeholder: "bold on-screen text, offer in the middle, Get quote at the end", wide: true },
  { key: "angle", label: "Angle", placeholder: "trust and consistency: the same vetted, insured cleaner every visit", wide: true },
];

export function ScoutForm({ brands }: { brands: Brand[] }) {
  const first = brands.find((b) => !b.demo) ?? brands[0];
  const [brandId, setBrandId] = useState(first.id);
  const [niche, setNiche] = useState(first.niche ?? "");
  const [home, setHome] = useState(toCode(first.country));
  const [markets, setMarkets] = useState<string[]>(defaultMarkets(toCode(first.country)));
  const [marketsTouched, setMarketsTouched] = useState(false);
  const [keywords, setKeywords] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const addKeywords = (raw: string) => {
    const next = parseKeywords([...keywords, raw].join("\n"));
    setKeywords(next);
    setDraft("");
  };

  const pickBrand = (id: string) => {
    setBrandId(id);
    const b = brands.find((x) => x.id === id);
    if (!b) return;
    if (!niche.trim() && b.niche) setNiche(b.niche);
    if (b.country) pickHome(toCode(b.country));
  };

  const pickHome = (code: string) => {
    setHome(code);
    setMarkets((m) => (marketsTouched ? m.filter((x) => x !== code) : defaultMarkets(code)));
  };

  const toggleMarket = (code: string) => {
    setMarketsTouched(true);
    setMarkets((m) => (m.includes(code) ? m.filter((x) => x !== code) : [...m, code]));
  };

  /** onSubmit, not a form action: a function action resets uncontrolled fields, so one error would wipe the form. */
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const all = parseKeywords([...keywords, draft].join("\n"));
    if (!all.length) {
      setError("Add at least one keyword: type it and press Enter.");
      return;
    }
    setKeywords(all);
    setDraft("");
    const fd = new FormData(e.currentTarget);
    fd.set("keywords", all.join("\n"));
    startTransition(async () => {
      const res = await createScout(fd);
      if (res && "error" in res) setError(res.error);
    });
  }

  // Show the common markets first, then the rest of the list.
  const marketOptions = [
    ...DEFAULT_MARKETS.map((c) => COUNTRIES.find((x) => x.code === c)!),
    ...COUNTRIES.filter((c) => !DEFAULT_MARKETS.includes(c.code)),
  ].filter((c) => c.code !== home);

  return (
    <form onSubmit={submit} className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
      <div className="overflow-hidden rounded-[var(--panel-radius)] border border-[var(--line)] bg-[var(--surface)]">
        <Section n={1} title="Who the ad is for" sub="The brand kit supplies the logo, colours, voice and the facts the remake may claim.">
          <Field label="Brand kit" htmlFor="brand">
            <SelectWrap>
              <select id="brand" name="brand" required value={brandId} onChange={(e) => pickBrand(e.target.value)} className={`${input} appearance-none pr-10`}>
                {brands.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}{b.demo ? " (demo)" : ""}</option>
                ))}
              </select>
            </SelectWrap>
          </Field>
          <Field label="Niche or service" htmlFor="niche" hint="What the business sells, in plain words. The scout uses it to judge which ads are relevant.">
            <input id="niche" name="niche" required maxLength={120} value={niche} onChange={(e) => setNiche(e.target.value)}
              placeholder="office and commercial cleaning" className={input} />
          </Field>
          <Field label="Keywords" htmlFor="kw-draft" hint="What people type into the Ad Library. Press Enter or a comma after each one. Claude adds related keywords on top.">
            <div className="flex min-h-11 flex-wrap items-center gap-1.5 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-2 py-1.5 transition-colors hover:border-[var(--hover-line,rgba(12,12,13,.2))] focus-within:border-[var(--ink)] focus-within:ring-1 focus-within:ring-[var(--ink)]">
              {keywords.map((k) => (
                <span key={k} className="inline-flex items-center gap-1 rounded-md border border-[var(--rule)] bg-[var(--surface-2)] py-0.5 pl-2 pr-0.5 text-[13px] leading-5">
                  {k}
                  <button type="button" aria-label={`Remove ${k}`} onClick={() => setKeywords(keywords.filter((x) => x !== k))}
                    className="grid size-5 place-items-center rounded text-[var(--muted)] hover:bg-[var(--rule)] hover:text-[var(--ink)]">
                    <svg viewBox="0 0 16 16" className="size-3" aria-hidden><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
                  </button>
                </span>
              ))}
              <input
                id="kw-draft"
                value={draft}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v.includes(",")) addKeywords(v);
                  else setDraft(v);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (draft.trim()) addKeywords(draft);
                  } else if (e.key === "Backspace" && !draft && keywords.length) {
                    setKeywords(keywords.slice(0, -1));
                  }
                }}
                onBlur={() => draft.trim() && addKeywords(draft)}
                placeholder={keywords.length ? "Add another…" : "office cleaning, commercial cleaning"}
                className="h-7 min-w-[10rem] flex-1 bg-transparent px-1.5 text-[14px] outline-none placeholder:text-[#a3a3a9]"
              />
            </div>
            <input type="hidden" name="keywords" value={keywords.join("\n")} />
          </Field>
        </Section>

        <Section n={2} title="Where to look" sub="The home country is searched in depth. Other markets add proven ideas from abroad.">
          <div className="grid gap-5 md:grid-cols-2">
            <Field label="Home country" htmlFor="country">
              <SelectWrap>
                <select id="country" name="country" required value={home} onChange={(e) => pickHome(e.target.value)} className={`${input} appearance-none pr-10`}>
                  {COUNTRIES.map((c) => (
                    <option key={c.code} value={c.code}>{c.name}</option>
                  ))}
                </select>
              </SelectWrap>
            </Field>
            <Field label="City" htmlFor="city" optional hint="Narrows the home search and the campaign name.">
              <input id="city" name="city" maxLength={80} placeholder="Leeds" className={input} />
            </Field>
          </div>
          <Field label="Other markets" hint={markets.length ? `${markets.length} selected` : "None: the scout will only look at home."}>
            <div className="flex flex-wrap gap-1.5">
              {marketOptions.map((c) => {
                const on = markets.includes(c.code);
                return (
                  <button key={c.code} type="button" aria-pressed={on} onClick={() => toggleMarket(c.code)}
                    className={`inline-flex h-9 items-center gap-1.5 rounded-full border bg-[var(--surface)] pl-3 pr-3.5 text-[13px] font-medium text-[var(--ink)] transition-colors ${
                      on ? "border-[var(--ink)] shadow-[inset_0_0_0_0.5px_var(--ink)]" : "border-[var(--line)] hover:border-[var(--hover-line,rgba(12,12,13,.2))]"
                    }`}>
                    <span className="flag">{c.flag}</span>
                    {c.name}
                    {/* Always rendered so toggling never changes the chip's width. */}
                    <svg viewBox="0 0 16 16" className={`-mr-0.5 size-3.5 transition-opacity ${on ? "opacity-100" : "opacity-0"}`} aria-hidden>
                      <path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                );
              })}
            </div>
            {markets.map((m) => <input key={m} type="hidden" name="markets" value={m} />)}
          </Field>
        </Section>

        <Section n={3} title="The ad you want" sub="Leave a box empty and the scout decides from what's working.">
          <div className="grid gap-5 md:grid-cols-2">
            {AD_FIELDS.map((f) => (
              <div key={f.key} className={f.wide ? "md:col-span-2" : undefined}>
                <Field label={f.label} htmlFor={`ad_${f.key}`} optional>
                  <input id={`ad_${f.key}`} name={`ad_${f.key}`} maxLength={400} placeholder={f.placeholder} className={input} />
                </Field>
              </div>
            ))}
          </div>
        </Section>

      </div>

      <aside className="grid gap-3 lg:sticky lg:top-[81px]">
        <div className="rounded-[var(--panel-radius)] border border-[var(--line)] bg-[var(--surface-2)] p-5">
          <h2 className="text-[14px] font-semibold leading-5 text-[var(--ink)]">What happens next</h2>
          <ol className="mt-3 grid gap-2.5 text-[13px] leading-5 text-[var(--ink)]">
            <li className="flex gap-3"><span className="w-2 shrink-0 font-mono text-[12px] leading-5 text-[var(--muted)]">1</span>The scout searches Meta&apos;s Ad Library for your keywords, at home and in the other markets.</li>
            <li className="flex gap-3"><span className="w-2 shrink-0 font-mono text-[12px] leading-5 text-[var(--muted)]">2</span>Claude filters out the irrelevant ones, then watches the best ads and scores them.</li>
            <li className="flex gap-3"><span className="w-2 shrink-0 font-mono text-[12px] leading-5 text-[var(--muted)]">3</span>You get a list to remake and ideas to borrow. It takes about 15–25 minutes.</li>
          </ol>
          <p className="mt-4 border-t border-[var(--rule)] pt-3 text-[12px] leading-[18px] text-[var(--muted)]">
            Until the cloud worker is deployed, it runs on the laptop&apos;s scout runner:{" "}
            <code className="font-mono text-[var(--ink)]">python -m remaker scout-runner</code>
          </p>
        </div>

        {error && (
          <p role="alert" className="rounded-[10px] border border-[var(--danger,#b42318)]/25 bg-[var(--surface)] px-3.5 py-2.5 text-[13px] leading-5 text-[var(--danger,#b42318)]">
            {error}
          </p>
        )}
        <Submit pending={pending} />
      </aside>
    </form>
  );
}
