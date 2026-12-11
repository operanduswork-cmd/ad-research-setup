import { Suspense } from "react";
import { getDb, schema } from "@/db";
import { Loading, PageTitle } from "@/components/ui";
import { createBrand } from "./actions";
import { BrandsTable } from "./BrandsTable";

async function Brands() {
  const db = getDb();
  const [brands, gens] = await Promise.all([db.select().from(schema.brands), db.select().from(schema.generations)]);
  const count = new Map<string, number>();
  gens.forEach((g) => count.set(g.brandId ?? "", (count.get(g.brandId ?? "") ?? 0) + 1));
  const rows = brands.map((b) => {
    const kit = b.kit as { proof?: string[]; look?: { colours?: string[] } };
    return {
      _href: `/brands/${b.id}`,
      name: b.name + (b.demo ? " (demo)" : ""),
      niche: b.niche,
      country: b.country,
      colours: (kit.look?.colours ?? []).join(" "),
      proof: kit.proof?.length ?? 0,
      videos: count.get(b.id) ?? 0,
    };
  });
  return (
    <BrandsTable
      empty="No brand kits yet."
      rows={rows}
      columns={[
        { key: "name", label: "Brand" },
        { key: "niche", label: "Niche" },
        { key: "country", label: "Country" },
        { key: "colours", label: "Colours" },
        { key: "proof", label: "Proof facts", num: true },
        { key: "videos", label: "In Ad Wizard", num: true },
      ]}
    />
  );
}

export default function BrandsPage() {
  return (
    <>
      <PageTitle title="Brand kits" sub="Everything a brand gives us once (logo, colours, voice, products, people, facts we may claim). The Ad Wizard uses it for every ad.">
        <form action={createBrand} className="flex gap-2">
          <input name="name" required placeholder="New brand name" aria-label="New brand name"
            className="h-9 w-56 rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 text-sm text-[var(--ink)] outline-none transition-colors placeholder:text-[#a3a3a9] hover:border-[var(--hover-line,rgba(12,12,13,.2))] focus:border-[var(--ink)] focus:ring-1 focus:ring-[var(--ink)]" />
          <button className="h-9 rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 text-sm font-medium text-[var(--ink)] transition-colors hover:border-[var(--hover-line,rgba(12,12,13,.2))]">Add brand</button>
        </form>
      </PageTitle>
      <Suspense fallback={<Loading />}>
        <Brands />
      </Suspense>
    </>
  );
}
