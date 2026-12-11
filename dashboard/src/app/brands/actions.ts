"use server";

import { put } from "@vercel/blob";
import { mediaOn, putFile } from "@/lib/media";
import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { getDb, schema } from "@/db";
import { requireAuth } from "@/lib/guard";

const lines = (v: FormDataEntryValue | null) => String(v ?? "").split("\n").map((s) => s.trim()).filter(Boolean);
const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

type Kit = {
  identity?: Record<string, unknown>; look?: Record<string, unknown>; voice?: Record<string, unknown>;
  products?: Record<string, unknown>[]; proof?: string[]; [k: string]: unknown;
};

export async function createBrand(formData: FormData) {
  await requireAuth();
  const name = String(formData.get("name") || "").trim();
  if (!name) return;
  const id = slugify(name);
  const kit: Kit = { slug: id, identity: { name, country: "UK" }, look: { colours: [] }, voice: {}, products: [], people: [], proof: [], assets: [] };
  await getDb().insert(schema.brands).values({ id, name, kit, country: "UK" }).onConflictDoNothing();
  redirect(`/brands/${id}`);
}

export async function saveBrand(id: string, formData: FormData) {
  await requireAuth();
  const db = getDb();
  const [b] = await db.select().from(schema.brands).where(eq(schema.brands.id, id));
  if (!b) return;
  const kit = (b.kit ?? {}) as Kit;
  const name = String(formData.get("name") || b.name);
  const country = String(formData.get("country") || "UK");
  const niche = String(formData.get("niche") || "") || null;
  kit.identity = { ...(kit.identity ?? {}), name, country, niche, website: formData.get("website"), phone: formData.get("phone"), tagline: formData.get("tagline") };
  kit.look = { ...(kit.look ?? {}), colours: lines(formData.get("colours")), caption_style: formData.get("caption_style"), do: lines(formData.get("do")), dont: lines(formData.get("dont")) };
  kit.voice = { ...(kit.voice ?? {}), tone: formData.get("tone"), spelling: country, use_words: lines(formData.get("use_words")), avoid_words: lines(formData.get("avoid_words")) };
  kit.proof = lines(formData.get("proof"));
  const prod = { ...((kit.products ?? [])[0] ?? { id: "main" }), name: formData.get("product"), service: formData.get("service"), offer: formData.get("offer"), cta: formData.get("cta") };
  kit.products = [prod, ...(kit.products ?? []).slice(1)];
  await db.update(schema.brands).set({ name, country, niche, kit, updatedAt: new Date() }).where(eq(schema.brands.id, id));
  refresh();
}

export async function uploadAsset(id: string, formData: FormData) {
  await requireAuth();
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return;
  const kind = String(formData.get("kind") || "photo");
  const consent = kind === "person" ? formData.get("consent") === "on" : null;
  const key = `brands/${id}/${kind}/${Date.now()}-${file.name.replace(/[^\w.-]+/g, "_")}`;
  if (mediaOn()) await putFile(key, Buffer.from(await file.arrayBuffer()), file.type || undefined);
  else await put(key, file, { access: "private", addRandomSuffix: false, contentType: file.type || undefined });
  const db = getDb();
  await db.insert(schema.brandAssets).values({ brandId: id, kind, key, filename: file.name, consent, note: String(formData.get("note") || "") || null });
  if (kind === "logo") await db.update(schema.brands).set({ logo: key, updatedAt: new Date() }).where(eq(schema.brands.id, id));
  refresh();
}
