/**
 * The media store: a private Cloudflare R2 bucket behind the `rea-media` Worker (media-worker/).
 * MEDIA_URL = the Worker's origin, MEDIA_TOKEN = its shared secret (bearer for writes, HMAC key for signed reads).
 * Without MEDIA_URL the old Vercel Blob store is used (kept as a fallback during the move).
 */
import { createHmac } from "node:crypto";

export const mediaOn = () => !!(process.env.MEDIA_URL && process.env.MEDIA_TOKEN);

const base = () => (process.env.MEDIA_URL ?? "").replace(/\/+$/, "");
const enc = (key: string) => key.split("/").map(encodeURIComponent).join("/");

/** A short-lived link the browser can fetch directly (videos stream with Range from the Worker). */
export function signedUrl(key: string, ttlSeconds = 6 * 3600): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = createHmac("sha256", process.env.MEDIA_TOKEN ?? "").update(`${key}\n${exp}`).digest("hex");
  return `${base()}/o/${enc(key)}?exp=${exp}&sig=${sig}`;
}

export async function putFile(key: string, body: BodyInit | Buffer, contentType?: string): Promise<void> {
  const res = await fetch(`${base()}/o/${enc(key)}`, {
    method: "PUT",
    headers: { authorization: `Bearer ${process.env.MEDIA_TOKEN}`, "content-type": contentType || "application/octet-stream" },
    body: body as BodyInit,
  });
  if (!res.ok) throw new Error(`media upload ${key} failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
}

export async function getFile(key: string): Promise<Buffer | null> {
  const res = await fetch(`${base()}/o/${enc(key)}`, { headers: { authorization: `Bearer ${process.env.MEDIA_TOKEN}` } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`media read ${key} failed: ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}
