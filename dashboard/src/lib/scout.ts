/** Pure helpers for the "New campaign" scout form: the country list, slugs, validation and the config the laptop pipeline reads. */

/** Home countries the form offers. Meta Ad Library takes ISO 3166 alpha-2 codes. */
export const COUNTRIES: { code: string; name: string; flag: string }[] = [
  { code: "GB", name: "United Kingdom", flag: "🇬🇧" },
  { code: "IE", name: "Ireland", flag: "🇮🇪" },
  { code: "US", name: "United States", flag: "🇺🇸" },
  { code: "CA", name: "Canada", flag: "🇨🇦" },
  { code: "AU", name: "Australia", flag: "🇦🇺" },
  { code: "NZ", name: "New Zealand", flag: "🇳🇿" },
  { code: "FR", name: "France", flag: "🇫🇷" },
  { code: "DE", name: "Germany", flag: "🇩🇪" },
  { code: "NL", name: "Netherlands", flag: "🇳🇱" },
  { code: "BE", name: "Belgium", flag: "🇧🇪" },
  { code: "ES", name: "Spain", flag: "🇪🇸" },
  { code: "PT", name: "Portugal", flag: "🇵🇹" },
  { code: "IT", name: "Italy", flag: "🇮🇹" },
  { code: "CH", name: "Switzerland", flag: "🇨🇭" },
  { code: "AT", name: "Austria", flag: "🇦🇹" },
  { code: "SE", name: "Sweden", flag: "🇸🇪" },
  { code: "NO", name: "Norway", flag: "🇳🇴" },
  { code: "DK", name: "Denmark", flag: "🇩🇰" },
  { code: "FI", name: "Finland", flag: "🇫🇮" },
  { code: "PL", name: "Poland", flag: "🇵🇱" },
  { code: "AE", name: "United Arab Emirates", flag: "🇦🇪" },
  { code: "SA", name: "Saudi Arabia", flag: "🇸🇦" },
  { code: "QA", name: "Qatar", flag: "🇶🇦" },
  { code: "ZA", name: "South Africa", flag: "🇿🇦" },
  { code: "NG", name: "Nigeria", flag: "🇳🇬" },
  { code: "KE", name: "Kenya", flag: "🇰🇪" },
  { code: "IN", name: "India", flag: "🇮🇳" },
  { code: "SG", name: "Singapore", flag: "🇸🇬" },
  { code: "MY", name: "Malaysia", flag: "🇲🇾" },
  { code: "PH", name: "Philippines", flag: "🇵🇭" },
  { code: "HK", name: "Hong Kong", flag: "🇭🇰" },
  { code: "JP", name: "Japan", flag: "🇯🇵" },
  { code: "MX", name: "Mexico", flag: "🇲🇽" },
  { code: "BR", name: "Brazil", flag: "🇧🇷" },
];
const CODES = new Set(COUNTRIES.map((c) => c.code));

/** The pipeline's default markets abroad (discover.py), minus the home country. */
export const DEFAULT_MARKETS = ["IE", "US", "AU", "CA"];
export const defaultMarkets = (home: string) => DEFAULT_MARKETS.filter((m) => m !== home);

export const APIFY_CAP = { min: 0.1, max: 2, default: 0.5 };
export const AUTO_APPROVE = { min: 0, max: 50, default: 2 };

/** Route segments under /campaigns that a campaign slug must never take. */
const RESERVED = new Set(["new"]);

export const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/g, "");

/** Base slug from the niche plus the city (or the country when there is no city). */
export function baseSlug(niche: string, city: string | null, country: string) {
  const s = slugify(`${city || country} ${niche}`) || "campaign";
  return RESERVED.has(s) ? `${s}-campaign` : s;
}

/** Candidate slugs in order: base, base-2, base-3 … */
export function slugCandidate(base: string, n: number) {
  return n <= 1 ? base : `${base}-${n}`;
}

/** Split keyword text on commas and newlines; trim, dedupe (case-insensitive), cap length and count. */
export function parseKeywords(raw: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of raw.split(/[,\n]/)) {
    const k = part.trim().replace(/\s+/g, " ").slice(0, 80);
    if (!k || seen.has(k.toLowerCase())) continue;
    seen.add(k.toLowerCase());
    out.push(k);
  }
  return out.slice(0, 20);
}

export const AD_WANTED_KEYS = ["offer", "offer_style", "angle"] as const;
export type AdWanted = Partial<Record<(typeof AD_WANTED_KEYS)[number], string>>;

export type ScoutInput = {
  brand: string;
  niche: string;
  keywords: string[];
  country: string;
  markets: string[];
  city: string | null;
  adWanted: AdWanted;
  apifyCapUsd: number;
  autoApproveUsd: number;
};

const text = (fd: FormData, k: string, max = 300) => String(fd.get(k) ?? "").trim().replace(/\s+/g, " ").slice(0, max);
const money = (v: string) => Math.round(Number(v) * 100) / 100;

/** Check the form by hand (no zod here). Returns the first problem as a sentence, or the clean input. */
export function parseScoutForm(fd: FormData): { error: string } | { value: ScoutInput } {
  const brand = text(fd, "brand", 100);
  if (!brand) return { error: "Pick a brand kit." };
  const niche = text(fd, "niche", 120);
  if (!niche) return { error: "Say what the business does (niche or service)." };
  const keywords = parseKeywords(String(fd.get("keywords") ?? ""));
  if (!keywords.length) return { error: "Add at least one keyword." };
  const country = text(fd, "country", 2).toUpperCase();
  if (!CODES.has(country)) return { error: "Pick a home country from the list." };
  const markets = [...new Set(fd.getAll("markets").map((m) => String(m).toUpperCase()))]
    .filter((m) => m !== country);
  if (markets.some((m) => !CODES.has(m))) return { error: "One of the other markets isn't on the list." };
  const city = text(fd, "city", 80) || null;

  // The form no longer shows limits (owner, 4 Dec): the defaults apply unless a value is posted.
  const capRaw = text(fd, "apify_cap_usd", 10);
  const cap = capRaw ? money(capRaw) : APIFY_CAP.default;
  if (!Number.isFinite(cap) || cap < APIFY_CAP.min || cap > APIFY_CAP.max) {
    return { error: `The search cap must be between $${APIFY_CAP.min.toFixed(2)} and $${APIFY_CAP.max.toFixed(2)}.` };
  }
  const autoRaw = text(fd, "auto_approve_usd", 10);
  const auto = autoRaw ? money(autoRaw) : AUTO_APPROVE.default;
  if (!Number.isFinite(auto) || auto < AUTO_APPROVE.min || auto > AUTO_APPROVE.max) {
    return { error: `The auto-approve limit must be between $${AUTO_APPROVE.min} and $${AUTO_APPROVE.max}.` };
  }

  const adWanted: AdWanted = {};
  for (const k of AD_WANTED_KEYS) {
    const v = text(fd, `ad_${k}`, 400);
    if (v) adWanted[k] = v;
  }
  return { value: { brand, niche, keywords, country, markets, city, adWanted, apifyCapUsd: cap, autoApproveUsd: auto } };
}

/** The campaign JSON the laptop pipeline reads, shaped like campaigns/leeds-office-cleaning.json. Optional keys are left out when empty. */
export function buildScoutConfig(slug: string, v: ScoutInput, product: string | null): Record<string, unknown> {
  return {
    slug,
    brand: v.brand,
    ...(product ? { product } : {}),
    niche: v.niche,
    keywords: v.keywords,
    country: v.country,
    platform: "meta",
    objective: "leads",
    apify_cap_usd: v.apifyCapUsd,
    drafts: 2,
    max_seconds: 90,
    ...(v.city ? { city: v.city } : {}),
    per_keyword: 20,
    watch: 24,
    min_seconds: 8,
    max_remake_seconds: 60,
    ad_wanted: v.adWanted,
    markets: v.markets,
    max_keywords: 14,
    abroad_keywords: 6,
    snowball_pages: 20,
    local_competitors: false,
    home_watch: 14,
  };
}

/** First product id in a brand kit, if it has one. */
export function firstProductId(kit: unknown): string | null {
  const products = (kit as { products?: unknown } | null)?.products;
  if (!Array.isArray(products)) return null;
  const id = (products[0] as { id?: unknown } | undefined)?.id;
  return typeof id === "string" && id.trim() ? id : null;
}
