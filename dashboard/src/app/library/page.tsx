import { Suspense } from "react";
import { desc, eq, isNotNull } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { Loading } from "@/components/ui";
import { fileUrl } from "@/lib/labels";
import { utcDay } from "@/lib/wizard";
import { LABEL, PANEL, PRIMARY, RULE } from "../wizard/_components/bits";

const titleFor = (niche?: string | null) => {
  const n = niche?.trim();
  return n ? `${n.charAt(0).toUpperCase()}${n.slice(1)} video ad` : "Video ad";
};

async function Videos() {
  const g = schema.generations;
  const rows = await getDb()
    .select({
      id: g.id, finalVideo: g.finalVideo, description: g.description, createdAt: g.createdAt,
      brand: schema.brands.name, niche: schema.brands.niche,
    })
    .from(g)
    .leftJoin(schema.brands, eq(schema.brands.id, g.brandId))
    .where(isNotNull(g.finalVideo))
    .orderBy(desc(g.createdAt), desc(g.id));

  if (!rows.length) {
    return (
      <div className={`${PANEL} px-6 py-10`}>
        <h2 className="text-base font-semibold text-[var(--ink)]">No videos yet</h2>
        <p className="mt-1 max-w-md text-sm leading-[22px] text-[var(--muted)]">Finished videos from the Ad Wizard show up here.</p>
      </div>
    );
  }

  return (
    <ul className="flex flex-col gap-6">
      {rows.map((v) => {
        const copy = v.description?.trim();
        return (
          <li key={v.id} className={`${PANEL} grid overflow-hidden lg:grid-cols-[minmax(0,1fr)_360px]`}>
            <div className="self-start lg:p-3">
              <div className="aspect-video w-full overflow-hidden bg-black lg:rounded-[8px]">
                <video src={fileUrl(v.finalVideo)!} poster={fileUrl(`generations/${v.id}/poster.jpg`)!} controls playsInline preload="metadata" className="h-full w-full object-contain" />
              </div>
            </div>
            <div className="flex min-w-0 flex-col p-5 lg:p-6">
              {v.brand && <span className={LABEL}>{v.brand}</span>}
              <h2 className="mt-1 text-[20px] font-semibold leading-[26px] tracking-[-0.015em] text-[var(--ink)]">{titleFor(v.niche)}</h2>
              <span className="mt-1 text-[13px] leading-[18px] tabular-nums text-[var(--muted)]">{utcDay(v.createdAt)}</span>
              {copy && (
                <div className={`mt-5 border-t pt-4 ${RULE}`}>
                  <h3 className={LABEL}>Post description</h3>
                  <p className="mt-2 whitespace-pre-line break-words text-sm leading-[22px] text-[var(--ink)]">{copy}</p>
                </div>
              )}
              {/* A form, not a link: the browser then shows no file address on hover. */}
              <form action="/library/download" method="get" className="mt-6">
                <input type="hidden" name="v" value={v.id} />
                <button type="submit" className={`${PRIMARY} cursor-pointer`}>Download</button>
              </form>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export default function LibraryPage() {
  return (
    <>
      <header className="mb-6">
        <h1 className="text-[32px] font-semibold leading-[38px] tracking-[-0.025em] text-[var(--ink)]">Library</h1>
        <p className="mt-1.5 max-w-2xl text-sm leading-[22px] text-[var(--muted)]">Your finished videos, ready to download and post.</p>
      </header>
      <Suspense fallback={<Loading />}>
        <Videos />
      </Suspense>
    </>
  );
}
