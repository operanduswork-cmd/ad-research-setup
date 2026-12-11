"""Scout judging: match profile, niche-neutral hard filters, text judge, watch judge, ranking.

Niche knowledge lives in profile.json (written by Claude from the campaign + brand kit, editable), never in code.
All Claude calls run on the owner's subscription via `claude -p`.
"""
from __future__ import annotations

import json
import math
import re
import subprocess
from pathlib import Path

from . import claude as C

ARBITRAGE = re.compile(r"/article/|path-2-career|earningtricks|mindgenpro|home-is-love|/dsr\?|jobs?-?(?:finder|search)", re.I)


# ---------- profile ----------

PROFILE_PROMPT = """You are setting up a search of Meta's Ad Library for an ad agency. We are not looking for competitors as such:
we want ads from ANYONE (any country) running the kind of ad this client should run, to learn what works and remake it.

Client brand kit:
{kit}

Campaign:
{campaign}

Write the match profile used to find and judge competitor ads. Reply with ONLY a JSON object, no markdown:
{{
 "service": "<one line: exactly what the client sells>",
 "customer": "B2B" | "B2C" | "both",
 "in": ["<services/ads that count as a direct competitor ad>", ...],
 "out": ["<near-miss services or ad types that must NOT count, e.g. adjacent services, recruitment, courses for business owners, equipment sellers, content/article pages>", ...],
 "keywords": ["<12-15 exact phrases that advertisers of this service write in their ad text, most specific first;
               include plain variants like 'cleaners', 'cleaning company' and US/UK spellings and terms>"],
 "brands": ["<4-6 well-known companies (national or international) that advertise this service on Facebook>"],
 "maps_terms": ["<2-3 Google Maps searches that find local competitors>"],
 "visual_in": "<what the footage of a matching ad shows>",
 "visual_out": "<what the footage of a near-miss ad shows>"
}}
"""


def profile(c: dict, kit: dict, work: Path, refresh: bool = False) -> dict:
    p = work / "profile.json"
    if p.is_file() and not refresh:
        return json.loads(p.read_text(encoding="utf-8"))
    camp = {k: c.get(k) for k in ("niche", "keywords", "country", "city", "objective", "product")}
    kit_small = {k: kit.get(k) for k in ("identity", "products", "proof")}
    res = C.call(PROFILE_PROMPT.format(kit=json.dumps(kit_small, ensure_ascii=False, indent=1),
                                       campaign=json.dumps(camp, ensure_ascii=False, indent=1)),
                 work, model="opus", effort="medium")
    if err := C.failed(res):
        raise SystemExit(err)
    prof = C.json_reply(res.get("result", ""))
    for kw in c.get("keywords", []):  # the owner's own keywords always stay in
        if kw not in prof.setdefault("keywords", []):
            prof["keywords"].insert(0, kw)
    p.write_text(json.dumps(prof, indent=1, ensure_ascii=False), encoding="utf-8")
    return prof


# ---------- hard filters (niche-neutral) ----------

def hard_filter(ads: list[dict]) -> tuple[list[dict], dict[str, str]]:
    """Keep video ads with real copy and a real link. Returns (kept, {ad_id: reason dropped})."""
    kept, dropped, seen = [], {}, set()
    for a in ads:
        if a["collation_id"] in seen:
            dropped[a["ad_id"]] = "duplicate version"
            continue
        if not a.get("video_url"):
            dropped[a["ad_id"]] = "not a video"
        elif a.get("template"):
            dropped[a["ad_id"]] = "catalogue template, no real copy"
        elif ARBITRAGE.search(a.get("link") or ""):
            dropped[a["ad_id"]] = "article/arbitrage link"
        else:
            seen.add(a["collation_id"])
            kept.append(a)
    return kept, dropped


# ---------- text judge ----------

TEXT_PROMPT = """You judge competitor ads for an ad agency. The client: {service} (customer: {customer}).

COUNTS (direct competitor): {inn}
DOES NOT COUNT: {out}

For each ad below, decide from the advertiser, page category, ad text and link:
- service: a few words, what this ad actually sells
- customer: "B2B", "B2C" or "both"
- match: 3 = direct competitor selling the same service to the same customer; 2 = same service, mixed customers
  or a close variant; 1 = adjacent service; 0 = unrelated / spam / recruitment / not in English
- why: max 10 words

Reply with ONLY JSON, no markdown: {{"ads": [{{"ad_id": "...", "service": "...", "customer": "...", "match": 0, "why": "..."}}]}}
Every ad_id must appear exactly once.

Ads:
{ads}
"""


def text_judge(ads: list[dict], prof: dict, work: Path) -> dict[str, dict]:
    """Judge ads not judged before; cache in text_judge.json keyed by ad_id."""
    cache_p = work / "text_judge.json"
    cache = json.loads(cache_p.read_text(encoding="utf-8")) if cache_p.is_file() else {}
    todo = [a for a in ads if a["ad_id"] not in cache]
    for i in range(0, len(todo), 60):
        batch = todo[i:i + 60]
        rows = [{"ad_id": a["ad_id"], "advertiser": a["page"], "page_category": a["categories"],
                 "title": a["title"][:120], "text": a["body"][:400], "link": a["link"][:90], "cta": a["cta"]} for a in batch]
        prompt = TEXT_PROMPT.format(service=prof["service"], customer=prof.get("customer", ""),
                                    inn="; ".join(prof.get("in", [])), out="; ".join(prof.get("out", [])),
                                    ads=json.dumps(rows, ensure_ascii=False, indent=1))
        res = C.call(prompt, work, model="sonnet", effort="low")
        if err := C.failed(res):
            raise SystemExit(err)
        for r in C.json_reply(res.get("result", "")).get("ads", []):
            if r.get("ad_id"):
                cache[str(r["ad_id"])] = r
        cache_p.write_text(json.dumps(cache, indent=1, ensure_ascii=False), encoding="utf-8")
    return cache


# ---------- watch judge ----------

def probe(video: Path) -> dict:
    p = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                        "stream=width,height:format=duration", "-of", "json", str(video)], capture_output=True, text=True)
    d = json.loads(p.stdout or "{}")
    st = (d.get("streams") or [{}])[0]
    return {"seconds": round(float((d.get("format") or {}).get("duration") or 0), 1), "w": st.get("width"), "h": st.get("height")}


def strip(video: Path, seconds: float, dest: Path) -> Path:
    """3 frames from the first 3 s (the hook) + 6 spread over the rest, one row, 240 px tall."""
    times = [0.3, 1.3, 2.6] + [3 + (seconds - 3.5) * k / 5 for k in range(6)] if seconds > 4 else [seconds * k / 8 for k in range(9)]
    tmp = dest.parent / f"_{dest.stem}"
    tmp.mkdir(exist_ok=True)
    for i, t in enumerate(times):
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-ss", f"{max(t, 0):.2f}", "-i", str(video), "-frames:v", "1",
                        "-vf", "scale=-2:240", str(tmp / f"{i}.jpg")], check=False)
    frames = [tmp / f"{i}.jpg" for i in range(len(times)) if (tmp / f"{i}.jpg").is_file()]
    inputs = sum((["-i", str(f)] for f in frames), [])
    subprocess.run(["ffmpeg", "-y", "-v", "error", *inputs, "-filter_complex",
                    "".join(f"[{i}]" for i in range(len(frames))) + f"hstack={len(frames)}", str(dest)], check=True)
    for f in frames:
        f.unlink()
    tmp.rmdir()
    return dest


def speech(video: Path) -> dict:
    from rea_video.speech import transcribe
    t = transcribe(video, language="en")
    lines = t.get("lines") or []
    return {"speech_s": round(sum(l["end"] - l["start"] for l in lines), 1), "transcript": " ".join(l["text"] for l in lines)[:800]}


WATCH_PROMPT = """You are a senior ad strategist judging competitor video ads for a client: {service} (customer: {customer}).
A matching ad's footage shows: {visual_in}
A near-miss ad's footage shows: {visual_out}

The client's remade ad will have NO voice: on-screen text, captions and music only.

THE AD THE CLIENT WANTS TO MAKE (cross-match every competitor ad against this):
{wanted}

For each ad, Read its frame strip image (9 frames left to right: the first 3 are from the first 3 seconds = the hook,
then 6 spread across the rest). Use the transcript and ad text too. Then score 0-5 (5 = best):
- relevance: does the FOOTAGE show the client's service for the client's customer?
- hook: would the first 3 seconds stop a business owner scrolling?
- offer: is there a clear reason to act now (offer, guarantee, specific benefit)?
- cta: is the next step obvious (quote, call, book)?
- production: does it look professional and trustworthy?
- mute: does the full message survive with the sound OFF, from on-screen text alone? (all-voiceover with no text = 0-1)
- honesty_risk: 0-5, how much the ad depends on real results (before/after, real staff, real testimonials) that a remake would have to fake
- fit: 0-5, how close this competitor ad is to THE AD THE CLIENT WANTS TO MAKE: same format/shape and length,
  same style of footage and text, same angle/message, same kind of offer and button. 5 = a near-perfect template for it.
- fit_why: one line, what matches and what doesn't
Then:
- asset: "remake" (copy the whole structure for the client), "steal_hook" (only the opening idea is worth taking),
  "steal_look" (the visual style/production is the thing to copy, not the structure) or "skip"
- steal: one line, what exactly to take from it
- why: one line, the honest verdict

Reply with ONLY JSON, no markdown: {{"ads": [{{"ad_id": "...", "relevance": 0, "hook": 0, "offer": 0, "cta": 0, "production": 0,
"mute": 0, "honesty_risk": 0, "fit": 0, "fit_why": "...", "asset": "skip", "steal": "...", "why": "..."}}]}}

Ads:
{ads}
"""


def wanted_text(c: dict) -> str:
    w = c.get("ad_wanted") or {}
    if isinstance(w, str):
        return w
    return "\n".join(f"- {k}: {v}" for k, v in w.items()) or "(not given: judge fit as general usefulness for the client)"


def watch_judge(ads: list[dict], prof: dict, work: Path, video_dir: Path, batch: int = 5, wanted: str = "") -> dict[str, dict]:
    """ads must already have 'video' (local path) and media facts. Cache in watch_judge.json keyed by ad_id.
    A verdict cached without (or with a different) wanted-ad description is judged again."""
    cache_p = work / "watch_judge.json"
    cache = json.loads(cache_p.read_text(encoding="utf-8")) if cache_p.is_file() else {}
    todo = [a for a in ads if a["ad_id"] not in cache or cache[a["ad_id"]].get("_wanted") != wanted]
    for i in range(0, len(todo), batch):
        rows = []
        for a in todo[i:i + batch]:
            rows.append({"ad_id": a["ad_id"], "advertiser": a["page"], "frames": f"frames/{a['ad_id']}.jpg",
                         "seconds": a["seconds"], "shape": f"{a['w']}x{a['h']}", "speech_seconds": a["speech_s"],
                         "transcript": a["transcript"][:500], "ad_text": a["body"][:300], "cta_button": a["cta"]})
        prompt = WATCH_PROMPT.format(service=prof["service"], customer=prof.get("customer", ""),
                                     visual_in=prof.get("visual_in", ""), visual_out=prof.get("visual_out", ""),
                                     wanted=wanted, ads=json.dumps(rows, ensure_ascii=False, indent=1))
        print(f"  watching ads {i + 1}-{i + len(rows)} of {len(todo)} (Claude, subscription)...", flush=True)
        res = C.call(prompt, work, model="opus", effort="medium", tools=("Read",),
                     images=[r["frames"] for r in rows])
        if err := C.failed(res):
            raise SystemExit(err)
        for r in C.json_reply(res.get("result", "")).get("ads", []):
            if r.get("ad_id"):
                cache[str(r["ad_id"])] = dict(r, _wanted=wanted)
        cache_p.write_text(json.dumps(cache, indent=1, ensure_ascii=False), encoding="utf-8")
    return cache


# ---------- rank ----------

def proof(a: dict) -> float:
    days = min(a.get("days", 0), 365)
    return round(0.5 * math.log1p(days) / math.log1p(365)
                 + 0.3 * min(math.log2(1 + (a.get("variants") or 1)) / 3, 1)
                 + 0.2 * min((a.get("page_live_ads") or 1) / 5, 1), 3)


# Campaign objective -> Meta CTA buttons that serve it (1.0); LEARN_MORE / no button is neutral (0.5); others 0.
OBJECTIVE_CTAS = {
    "leads": {"GET_QUOTE", "CONTACT_US", "SIGN_UP", "CALL_NOW", "BOOK_NOW", "BOOK_TRAVEL", "SEND_WHATSAPP_MESSAGE",
              "WHATSAPP_MESSAGE", "MESSAGE_PAGE", "SEND_MESSAGE", "GET_OFFER", "REQUEST_TIME", "APPLY_NOW_LEAD", "SUBSCRIBE"},
    "sales": {"SHOP_NOW", "ORDER_NOW", "BUY_NOW", "GET_OFFER", "BUY_TICKETS", "GET_DEAL"},
    "traffic": {"LEARN_MORE", "SEE_MORE", "WATCH_MORE", "VISIT_WEBSITE"},
}
NEUTRAL_CTAS = {"LEARN_MORE", "", "NO_BUTTON"}


def objective_fit(a: dict, objective: str | None) -> float:
    good = OBJECTIVE_CTAS.get((objective or "").lower())
    if not good:
        return 1.0  # awareness / unknown objective: any button is fine
    cta = (a.get("cta_type") or "").upper()
    return 1.0 if cta in good else 0.5 if cta in NEUTRAL_CTAS else 0.0


def score(a: dict, w: dict, campaign: dict | None = None) -> float:
    """Closeness to the ad the client wants to make, then proof it worked, craft, and whether it works on mute."""
    c = campaign or {}
    craft = (w["hook"] + w["offer"] + w["cta"] + w["production"]) / 20
    fit = w.get("fit", w["relevance"]) / 5
    return round(0.30 * fit + 0.25 * proof(a) + 0.25 * craft + 0.15 * w["mute"] / 5
                 + 0.05 * objective_fit(a, c.get("objective")), 3)


def rank(ads: list[dict], text: dict[str, dict], watch: dict[str, dict], max_remake_s: float = 60,
         campaign: dict | None = None) -> dict:
    """Two lists, never padded, at most one ad per advertiser in each."""
    remake, steal, look, skipped = [], [], [], []
    rows = []
    for a in ads:
        t, w = text.get(a["ad_id"]), watch.get(a["ad_id"])
        if not t or not w:
            continue
        row = dict(a, match=t.get("match", 0), service=t.get("service", ""), judge=w, proof=proof(a), score=score(a, w, campaign),
                   objective_fit=objective_fit(a, (campaign or {}).get("objective")))
        if row["match"] < 2 or w["relevance"] < 3:
            row["verdict"] = f"off-target: {t.get('service', '')} (match {row['match']}, relevance {w['relevance']})"
            skipped.append(row)
            continue
        rows.append(row)
    rows.sort(key=lambda r: r["score"], reverse=True)
    used: set[str] = set()  # one advertiser per list AND across lists; some advertisers run several pages

    def who(r: dict) -> set[str]:
        return {r["page_id"], re.sub(r"[^a-z0-9]", "", (r.get("page") or "").lower())} - {""}

    for r in rows:
        w = r["judge"]
        can_remake = (w["asset"] == "remake" and w["mute"] >= 3 and r.get("seconds", 999) <= max_remake_s
                      and w.get("honesty_risk", 0) <= 3 and w.get("fit", 5) >= 3)
        if who(r) & used:
            r["verdict"] = r.get("verdict") or "second ad from same advertiser"
            skipped.append(r)
            continue
        if can_remake:
            remake.append(r)
        elif w["asset"] in ("remake", "steal_hook") and w["hook"] >= 4:
            r["verdict"] = "hook worth stealing" + ("" if w["asset"] == "steal_hook" else " (whole ad not remakeable on mute)")
            steal.append(r)
        elif (w["asset"] == "steal_look" or w["relevance"] >= 4) and w["production"] >= 4:
            r["verdict"] = "look worth copying"
            look.append(r)
        else:
            r["verdict"] = r.get("verdict") or "watched, not strong enough"
            skipped.append(r)
            continue
        used |= who(r)
    return {"remake": remake, "steal_hook": steal, "steal_look": look, "skipped": skipped}
