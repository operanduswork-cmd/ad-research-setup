import { Suspense } from "react";
import Link from "next/link";
import { asc } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { Loading } from "@/components/ui";
import { ScoutForm } from "./ScoutForm";

async function Form() {
  const brands = await getDb()
    .select({ id: schema.brands.id, name: schema.brands.name, niche: schema.brands.niche, country: schema.brands.country, demo: schema.brands.demo })
    .from(schema.brands)
    .orderBy(asc(schema.brands.name));

  if (!brands.length) {
    return (
      <div className="rounded-[var(--panel-radius)] border border-[var(--line)] bg-[var(--surface)] p-6 lg:p-8">
        <p className="text-[20px] font-semibold leading-[26px] tracking-[-0.015em]">Add a brand kit first</p>
        <p className="mt-1.5 max-w-lg text-[14px] leading-[22px] text-[var(--muted)]">
          Every campaign scouts ads for one brand. Create its kit, then come back here.
        </p>
        <Link href="/brands" className="mt-5 inline-flex h-9 items-center rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 text-sm font-medium text-[var(--ink)] transition-colors hover:border-[var(--hover-line,rgba(12,12,13,.2))]">
          Go to brand kits
        </Link>
      </div>
    );
  }
  return <ScoutForm brands={brands} />;
}

export default function NewCampaignPage() {
  return (
    <>
      <header className="mb-8">
        <nav aria-label="Breadcrumb" className="mb-2 flex items-center gap-1.5 text-[13px] leading-[18px] text-[var(--muted)]">
          <Link href="/campaigns" className="hover:text-[var(--ink)]">Campaigns</Link>
          <span aria-hidden>/</span>
          <span>New</span>
        </nav>
        <h1 className="text-[32px] font-semibold leading-[38px] tracking-[-0.025em] text-[var(--ink)]">Scout a new campaign</h1>
        <p className="mt-2 max-w-2xl text-[14px] leading-[22px] text-[var(--muted)]">
          Tell the scout who the ad is for and what it should look like. It finds the ads already working in Meta&apos;s Ad Library and sorts them into what to remake and what to borrow.
        </p>
      </header>
      <Suspense fallback={<Loading />}>
        <Form />
      </Suspense>
    </>
  );
}
