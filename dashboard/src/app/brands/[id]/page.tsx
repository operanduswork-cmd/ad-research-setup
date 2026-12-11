import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { Card, Loading, PageTitle } from "@/components/ui";
import { STATUS, fileUrl } from "@/lib/labels";
import { saveBrand, uploadAsset } from "../actions";

type Kit = {
  identity?: { name?: string; country?: string; niche?: string; website?: string; phone?: string; tagline?: string };
  look?: { colours?: string[]; caption_style?: string; do?: string[]; dont?: string[]; fonts?: Record<string, string> };
  voice?: { tone?: string; use_words?: string[]; avoid_words?: string[] };
  products?: { name?: string; service?: string; offer?: string; cta?: string }[];
  proof?: string[];
};

const input =
  "w-full rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-[14px] leading-[22px] text-[var(--ink)] outline-none transition-colors hover:border-[var(--hover-line,rgba(12,12,13,.2))] focus:border-[var(--ink)] focus:ring-1 focus:ring-[var(--ink)]";
const ghost =
  "inline-flex h-9 items-center rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 text-sm font-medium text-[var(--ink)] transition-colors hover:border-[var(--hover-line,rgba(12,12,13,.2))]";

function Field({ label, name, value, area, hint }: { label: string; name: string; value?: string; area?: boolean; hint?: string }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[13px] font-medium leading-[18px] text-[var(--ink)]">{label}{hint && <span className="ml-1.5 font-normal text-[var(--muted)]">{hint}</span>}</span>
      {area ? <textarea name={name} defaultValue={value} rows={3} className={input} /> : <input name={name} defaultValue={value} className={input} />}
    </label>
  );
}

async function Content({ params }: { params: PageProps<"/brands/[id]">["params"] }) {
  const { id } = await params;
  const db = getDb();
  const [b] = await db.select().from(schema.brands).where(eq(schema.brands.id, id));
  if (!b) notFound();
  const [assets, gens] = await Promise.all([
    db.select().from(schema.brandAssets).where(eq(schema.brandAssets.brandId, id)).orderBy(desc(schema.brandAssets.createdAt)),
    db.select().from(schema.generations).where(eq(schema.generations.brandId, id)),
  ]);
  const kit = b.kit as Kit;
  const idt = kit.identity ?? {}, look = kit.look ?? {}, voice = kit.voice ?? {}, prod = kit.products?.[0] ?? {};
  const save = saveBrand.bind(null, id);
  const upload = uploadAsset.bind(null, id);
  return (
    <>
      <PageTitle title={b.name} sub={b.demo ? "DEMO brand: every fact is made up for testing." : `${b.niche ?? ""} ${b.country ? `· ${b.country}` : ""}`}>
        {b.logo && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={fileUrl(b.logo)!} alt={`${b.name} logo`} className="h-12 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] p-1" />
        )}
      </PageTitle>
      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr] lg:items-start">
        <Card title="Brand kit">
          <form action={save} className="grid gap-4 md:grid-cols-2">
            <Field label="Name" name="name" value={b.name} />
            <Field label="Niche" name="niche" value={b.niche ?? idt.niche} />
            <label className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium leading-[18px] text-[var(--ink)]">Country</span>
              <select name="country" defaultValue={b.country ?? "UK"} className={input}><option>UK</option><option>US</option></select>
            </label>
            <Field label="Website" name="website" value={idt.website} />
            <Field label="Phone" name="phone" value={idt.phone} />
            <Field label="Tagline" name="tagline" value={idt.tagline} />
            <Field label="Product / service" name="product" value={prod.name} />
            <Field label="What it is" name="service" value={prod.service} />
            <Field label="Offer" name="offer" value={prod.offer} />
            <Field label="Call to action" name="cta" value={prod.cta} />
            <Field label="Colours" name="colours" value={(look.colours ?? []).join("\n")} area hint="one hex per line" />
            <Field label="Caption style" name="caption_style" value={look.caption_style} area />
            <Field label="Tone of voice" name="tone" value={voice.tone} area />
            <Field label="Proof: facts we may claim" name="proof" value={(kit.proof ?? []).join("\n")} area hint="one per line; nothing else gets claimed" />
            <Field label="Words to use" name="use_words" value={(voice.use_words ?? []).join("\n")} area />
            <Field label="Words to avoid" name="avoid_words" value={(voice.avoid_words ?? []).join("\n")} area />
            <Field label="Do" name="do" value={(look.do ?? []).join("\n")} area />
            <Field label="Don't" name="dont" value={(look.dont ?? []).join("\n")} area />
            <div className="border-t border-[var(--rule)] pt-4 md:col-span-2">
              <button className="inline-flex h-9 items-center rounded-full bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--accent-ink)] shadow-[inset_0_0_0_1px_rgba(12,12,13,0.08)] transition hover:brightness-95">Save kit</button>
            </div>
          </form>
        </Card>
        <div className="flex flex-col gap-6">
          <Card title="Assets">
            <form action={upload} className="mb-5 flex flex-col gap-2.5 border-b border-[var(--rule)] pb-5 text-[14px]">
              <input type="file" name="file" required className="text-[13px] text-[var(--muted)] file:mr-3 file:h-8 file:rounded-full file:border file:border-solid file:border-[var(--line)] file:bg-[var(--surface)] file:px-3 file:text-[13px] file:font-medium file:text-[var(--ink)]" />
              <div className="flex flex-wrap gap-2">
                <select name="kind" className={input + " w-auto"}>
                  <option value="logo">Logo</option>
                  <option value="product">Product photo</option>
                  <option value="premises">Premises photo</option>
                  <option value="person">Person (staff / ambassador)</option>
                  <option value="footage">Footage (under 4 MB here; bigger from the laptop)</option>
                  <option value="guideline">Brand guideline (PDF)</option>
                </select>
                <label className="flex items-center gap-1.5 text-[13px] text-[var(--ink)]"><input type="checkbox" name="consent" className="accent-[var(--ink)]" /> person agreed to appear</label>
              </div>
              <input name="note" placeholder="Note (optional)" className={input} />
              <button className={`${ghost} self-start`}>Upload</button>
            </form>
            <ul className="grid grid-cols-3 gap-2">
              {assets.map((a) => (
                <li key={a.id} className="text-[12px] leading-4 text-[var(--muted)]">
                  {/\.(jpe?g|png|webp|svg)$/i.test(a.filename) ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={fileUrl(a.key)!} alt={a.filename} className="aspect-square w-full rounded-lg border border-[var(--line)] object-cover" />
                  ) : (
                    <a href={fileUrl(a.key)!} className="flex aspect-square items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--surface-2)] text-[13px] text-[var(--ink)] underline underline-offset-4">open</a>
                  )}
                  <div className="mt-1.5 truncate">{a.kind}{a.kind === "person" ? (a.consent ? " ✓ consent" : " ✗ no consent") : ""}</div>
                </li>
              ))}
              {assets.length === 0 && <li className="col-span-3 text-[14px] text-[var(--muted)]">No assets yet.</li>}
            </ul>
          </Card>
          <Card title="In Ad Wizard">
            <ul className="text-[14px] leading-[22px]">
              {gens.map((g) => (
                <li key={g.id} className="flex justify-between gap-3 border-t border-[var(--rule)] py-2 first:border-0 first:pt-0">
                  <Link href={`/generations/${g.id}`} className="truncate font-medium text-[var(--ink)] underline-offset-4 hover:underline">{g.id}</Link>
                  <span className="shrink-0 text-[13px] text-[var(--muted)]">{STATUS[g.status] ?? g.status}</span>
                </li>
              ))}
              {gens.length === 0 && <li className="text-[var(--muted)]">None yet.</li>}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}

export default function BrandPage(props: PageProps<"/brands/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={props.params} />
    </Suspense>
  );
}
