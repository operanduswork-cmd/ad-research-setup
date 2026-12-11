/**
 * Download one private Blob file to a local path. The Modal worker uses it to fetch a brand kit's logo:
 *   npx tsx scripts/fetch-blob.ts brands/demo-cleaning/logo.png /data/brands/demo-cleaning/logo.png
 * Needs BLOB_READ_WRITE_TOKEN in the environment.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { get } from "@vercel/blob";
import { getFile, mediaOn } from "../src/lib/media";

async function main() {
  const [key, dest] = process.argv.slice(2);
  if (!key || !dest) throw new Error("usage: tsx scripts/fetch-blob.ts <key> <dest>");
  let buf: Buffer | null;
  if (mediaOn()) {
    buf = await getFile(key);
  } else {
    const res = await get(key, { access: "private" });
    buf = res?.stream ? Buffer.from(await new Response(res.stream).arrayBuffer()) : null;
  }
  if (!buf) throw new Error(`not found in the media store: ${key}`);
  await mkdir(path.dirname(dest), { recursive: true });
  await writeFile(dest, buf);
  console.log(`${key} -> ${dest} (${buf.length} bytes)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
