import { Suspense } from "react";
import { redirect } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { Loading } from "@/components/ui";

/** Old generation links (brand kits, bookmarks) open the Ad Wizard page of the job that made that generation. */
async function Forward({ params }: { params: PageProps<"/generations/[id]">["params"] }): Promise<never> {
  const { id } = await params;
  const [job] = await getDb().select({ id: schema.jobs.id }).from(schema.jobs)
    .where(eq(schema.jobs.generationId, id)).orderBy(desc(schema.jobs.id)).limit(1);
  redirect(job ? `/wizard/${job.id}` : "/wizard");
}

export default function GenerationRedirect(props: PageProps<"/generations/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Forward params={props.params} />
    </Suspense>
  );
}
