import { Suspense } from "react";
import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { Card, LabelChip, Loading, MixBar, PageTitle } from "@/components/ui";
import { fileUrl, label, secs } from "@/lib/labels";

export async function Breakdown({ id }: { id: string }) {
  const db = getDb();
  const [ad] = await db.select().from(schema.sourceAds).where(eq(schema.sourceAds.id, id));
  if (!ad) notFound();
  const shots = await db.select().from(schema.shots).where(eq(schema.shots.adId, id)).orderBy(asc(schema.shots.idx));
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 md:grid-cols-[1.3fr_1fr]">
        <Card>
          {ad.youtubeId ? (
            <div className="aspect-video overflow-hidden rounded-lg bg-black">
              <iframe
                className="h-full w-full"
                src={`https://www.youtube-nocookie.com/embed/${ad.youtubeId}`}
                title={`${ad.brand} ad`}
                allow="encrypted-media; picture-in-picture"
                allowFullScreen
              />
            </div>
          ) : ad.video ? (
            <video controls preload="metadata" className="mx-auto max-h-[70vh] rounded-lg bg-black" src={fileUrl(ad.video)!} />
          ) : null}
          <p className="mt-2 text-xs text-slate-500">
            Source: {ad.brand} · <a className="underline" href={ad.url ?? "#"} target="_blank" rel="noreferrer">
              original on {ad.url?.includes("facebook.com") ? "Meta Ad Library" : "YouTube"}
            </a>
          </p>
        </Card>
        <Card title="What makes it work">
          <p className="text-sm">{ad.storySummary}</p>
          {ad.hook && <p className="mt-3 text-sm"><b>Hook:</b> {ad.hook}</p>}
          {!!ad.highlights?.length && (
            <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-700">
              {ad.highlights.filter(Boolean).map((h, i) => <li key={i}>{h}</li>)}
            </ul>
          )}
        </Card>
      </div>
      <Card title="How it was made">
        <MixBar mix={ad.mix} />
        <p className="mt-3 text-xs text-slate-500">
          {ad.shotCount} shots · {secs(ad.duration)} · music about {ad.tempoBpm ? Math.round(ad.tempoBpm) : "?"} BPM · reviewed {ad.reviewedBy ? `by ${ad.reviewedBy} looking at every frame` : "by tools only"}
        </p>
      </Card>
      <Card title="Shot by shot">
        <ol className="flex flex-col divide-y divide-slate-100">
          {shots.map((s) => (
            <li key={s.shotId} className="grid gap-4 py-4 md:grid-cols-[220px_1fr]">
              <div className="flex flex-col gap-2">
                {s.frameFirst && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={fileUrl(s.frameFirst)!} alt={`${s.shotId} first frame`} className="w-full rounded-md border border-slate-200" />
                )}
                <div className="text-xs text-slate-500">
                  Shot {s.idx} · {secs(s.start)}–{secs(s.end)} · {secs(s.end - s.start)}
                </div>
              </div>
              <div className="flex flex-col gap-2 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <LabelChip value={s.label} />
                  {s.toolLabel && s.toolLabel !== s.label && (
                    <span className="text-xs text-slate-500">tools first guessed <i>{label(s.toolLabel).name}</i>; the frame review corrected it</span>
                  )}
                  {s.role && <span className="rounded bg-slate-100 px-2 py-0.5 text-xs uppercase text-slate-600">{s.role}</span>}
                </div>
                {s.point && <p className="font-medium">{s.point}</p>}
                <p className="text-slate-700">{s.description}</p>
                {s.said && <p className="text-slate-600"><b>Voice-over:</b> “{s.said}”</p>}
                {(s.camera || s.light) && (
                  <p className="text-xs text-slate-500">
                    {s.camera && <><b>Camera:</b> {s.camera}<br /></>}
                    {s.light && <><b>Light:</b> {s.light}</>}
                  </p>
                )}
                {!!s.evidence?.length && (
                  <details className="text-xs text-slate-500">
                    <summary className="cursor-pointer">Evidence ({s.evidence.length})</summary>
                    <ul className="mt-1 list-disc pl-5">{s.evidence.map((e, i) => <li key={i}>{e}</li>)}</ul>
                  </details>
                )}
              </div>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}

async function Title({ params }: { params: PageProps<"/ads/[id]">["params"] }) {
  const { id } = await params;
  const [ad] = await getDb().select().from(schema.sourceAds).where(eq(schema.sourceAds.id, id));
  return <PageTitle title={ad ? `${ad.brand} ad` : id} sub={ad?.niche ? `Niche: ${ad.niche}` : undefined} />;
}

async function Body({ params }: { params: PageProps<"/ads/[id]">["params"] }) {
  const { id } = await params;
  return <Breakdown id={id} />;
}

export default function AdPage(props: PageProps<"/ads/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Title params={props.params} />
      <Body params={props.params} />
    </Suspense>
  );
}
