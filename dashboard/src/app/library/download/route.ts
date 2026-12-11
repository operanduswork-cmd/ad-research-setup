import { get } from "@vercel/blob";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { mediaOn, signedUrl } from "@/lib/media";

/**
 * Save a finished video as a file. /f/ redirects to another origin, where the browser ignores a link's `download`
 * attribute, so this streams the file from our own origin as an attachment. The proxy has checked the password cookie.
 */
export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("v");
  if (!id) return new Response("Not found", { status: 404 });
  const [row] = await getDb()
    .select({ key: schema.generations.finalVideo, brand: schema.brands.name })
    .from(schema.generations)
    .leftJoin(schema.brands, eq(schema.brands.id, schema.generations.brandId))
    .where(eq(schema.generations.id, id));
  if (!row?.key) return new Response("Not found", { status: 404 });

  let body: ReadableStream | null = null;
  if (mediaOn()) {
    const res = await fetch(signedUrl(row.key), { cache: "no-store" });
    if (res.ok) body = res.body;
  } else {
    body = (await get(row.key, { access: "private" }))?.stream ?? null;
  }
  if (!body) return new Response("Not found", { status: 404 });

  const name = (row.brand ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return new Response(body, {
    headers: {
      "content-type": "video/mp4",
      "content-disposition": `attachment; filename="${name ? `${name}-video` : "video"}.mp4"`,
      "cache-control": "private, no-store",
    },
  });
}
