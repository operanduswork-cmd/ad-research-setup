/**
 * rea-media: private file store for the ad scout dashboard (R2 bucket MEDIA).
 *
 *   PUT    /o/<key>                        Authorization: Bearer <MEDIA_TOKEN>   body = file, content-type kept
 *   DELETE /o/<key>                        Authorization: Bearer <MEDIA_TOKEN>
 *   GET    /o/<key>?exp=<unix s>&sig=<hex> signed link (HMAC-SHA256 of "<key>\n<exp>" with MEDIA_TOKEN), Range supported
 *   GET    /o/<key>                        Authorization: Bearer <MEDIA_TOKEN>   (server-side reads)
 *
 * The dashboard checks its own password, then redirects the browser to a short-lived signed link.
 */
interface Env {
  MEDIA: R2Bucket;
  MEDIA_TOKEN: string;
}

const enc = new TextEncoder();

async function hmacHex(secret: string, msg: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, enc.encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function sameString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

function bearerOk(req: Request, env: Env): boolean {
  const got = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  return !!env.MEDIA_TOKEN && sameString(got, env.MEDIA_TOKEN);
}

async function signedOk(url: URL, key: string, env: Env): Promise<boolean> {
  const exp = Number(url.searchParams.get("exp"));
  const sig = url.searchParams.get("sig") ?? "";
  if (!env.MEDIA_TOKEN || !Number.isFinite(exp) || exp < Date.now() / 1000) return false;
  return sameString(sig, await hmacHex(env.MEDIA_TOKEN, `${key}\n${exp}`));
}

function parseRange(h: string | null, size: number): { offset: number; length: number } | null {
  const m = h && /^bytes=(\d*)-(\d*)$/.exec(h.trim());
  if (!m || (m[1] === "" && m[2] === "")) return null;
  if (m[1] === "") { const n = Math.min(Number(m[2]), size); return { offset: size - n, length: n }; }
  const start = Number(m[1]);
  const end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  if (start >= size || end < start) return null;
  return { offset: start, length: end - start + 1 };
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/o/")) return new Response("not found", { status: 404 });
    const key = decodeURIComponent(url.pathname.slice(3));
    if (!key || key.includes("..")) return new Response("bad key", { status: 400 });

    if (req.method === "PUT") {
      if (!bearerOk(req, env)) return new Response("unauthorized", { status: 401 });
      const type = req.headers.get("content-type") ?? "application/octet-stream";
      const obj = await env.MEDIA.put(key, req.body, { httpMetadata: { contentType: type } });
      return Response.json({ ok: true, key, size: obj?.size ?? null });
    }
    if (req.method === "DELETE") {
      if (!bearerOk(req, env)) return new Response("unauthorized", { status: 401 });
      await env.MEDIA.delete(key);
      return Response.json({ ok: true, key });
    }
    if (req.method !== "GET" && req.method !== "HEAD") return new Response("method not allowed", { status: 405 });
    if (!bearerOk(req, env) && !(await signedOk(url, key, env))) return new Response("forbidden", { status: 403 });

    const head = await env.MEDIA.head(key);
    if (!head) return new Response("not found", { status: 404 });
    const range = parseRange(req.headers.get("range"), head.size);
    const headers = new Headers({
      "content-type": head.httpMetadata?.contentType ?? "application/octet-stream",
      "accept-ranges": "bytes",
      "cache-control": "private, max-age=3600",
      etag: head.httpEtag,
    });
    if (req.method === "HEAD") {
      headers.set("content-length", String(head.size));
      return new Response(null, { status: 200, headers });
    }
    if (range) {
      const obj = await env.MEDIA.get(key, { range });
      if (!obj) return new Response("not found", { status: 404 });
      headers.set("content-range", `bytes ${range.offset}-${range.offset + range.length - 1}/${head.size}`);
      headers.set("content-length", String(range.length));
      return new Response(obj.body, { status: 206, headers });
    }
    const obj = await env.MEDIA.get(key);
    if (!obj) return new Response("not found", { status: 404 });
    headers.set("content-length", String(head.size));
    return new Response(obj.body, { status: 200, headers });
  },
};
