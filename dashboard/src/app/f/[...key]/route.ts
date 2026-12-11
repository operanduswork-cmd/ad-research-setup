import { get } from "@vercel/blob";
import { mediaOn, signedUrl } from "@/lib/media";

/**
 * Serve a private media file. The proxy has already checked the password cookie.
 * R2 (MEDIA_URL set): redirect to a short-lived signed Worker link, so video Range requests go straight to Cloudflare.
 * Fallback: stream from Vercel Blob.
 */
export async function GET(request: Request, ctx: RouteContext<"/f/[...key]">) {
  const { key } = await ctx.params;
  const pathname = key.map(decodeURIComponent).join("/");
  if (mediaOn()) {
    return new Response(null, { status: 302, headers: { location: signedUrl(pathname), "cache-control": "private, max-age=300" } });
  }
  const range = request.headers.get("range");
  const res = await get(pathname, { access: "private", headers: range ? { range } : undefined });
  if (!res || !res.stream) return new Response("Not found", { status: 404 });
  const headers = new Headers({
    "content-type": res.blob.contentType ?? "application/octet-stream",
    "cache-control": "private, max-age=3600",
    "accept-ranges": "bytes",
  });
  for (const h of ["content-length", "content-range", "etag"]) {
    const v = res.headers.get(h);
    if (v) headers.set(h, v);
  }
  return new Response(res.stream, { status: res.headers.get("content-range") ? 206 : 200, headers });
}
