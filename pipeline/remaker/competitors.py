"""Local competitors: Google Maps (Apify compass~crawler-google-places, $0.004/place) + their Facebook page.

The Facebook link comes from each competitor's own homepage (fetched here, free) instead of the actor's paid
contacts add-on. Their ads are then pulled in ONE capped Ad Library run by discover.page_ads().
"""
from __future__ import annotations

import json
import re
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

MAPS_ACTOR = "compass~crawler-google-places"
PRICE_PER_PLACE = 0.004

FB = re.compile(r"https?://(?:www\.|m\.|business\.)?facebook\.com/(?!sharer|share|plugins|tr\b|tr\?|dialog|login|policy|privacy|"
                r"groups/|events/|watch|hashtag|help|legal|ads/|pages/create|photo|story)"
                r"(profile\.php\?id=\d+|[A-Za-z0-9.\-_]{3,}(?:/[A-Za-z0-9.\-_]+)?)", re.I)
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36"}


def facebook_of(website: str) -> str | None:
    if not website:
        return None
    try:
        req = urllib.request.Request(website, headers=UA)
        with urllib.request.urlopen(req, timeout=12) as r:
            html = r.read(600_000).decode("utf-8", errors="replace")
    except Exception:
        return None
    for m in FB.finditer(html):
        path = m.group(1).rstrip("/")
        if path.lower() in ("facebook", "home.php", "people") or re.match(r"^\d{4}/", path) or path.lower().endswith((".js", ".png", ".jpg", ".css")):
            continue
        return f"https://www.facebook.com/{path}/" if not path.startswith("profile.php") else f"https://www.facebook.com/{path}"
    return None


def maps(apify, c: dict, prof: dict, cap_usd: float, per_term: int = 25) -> tuple[list[dict], dict]:
    """apify: discover.run_actor. Returns (places, run meta)."""
    city = c.get("city") or ""
    country = {"GB": "United Kingdom", "UK": "United Kingdom", "IE": "Ireland", "US": "United States"}.get(c["country"], c["country"])
    terms = (prof.get("maps_terms") or c["keywords"][:2])[:3]
    per_term = min(per_term, int(cap_usd / PRICE_PER_PLACE / len(terms)))  # spend = places x $0.004, kept under cap
    if per_term < 5:
        print("  maps: skipped, not enough of the campaign cap left")
        return [], {}
    body = {"searchStringsArray": terms, "locationQuery": f"{city}, {country}",
            "maxCrawledPlacesPerSearch": per_term, "language": "en", "scrapeContacts": False,
            "scrapePlaceDetailPage": False}
    items, meta = apify(MAPS_ACTOR, body, cap_usd, PRICE_PER_PLACE, label="maps")
    places, seen = [], set()
    for p in items:
        pid = p.get("placeId") or p.get("title")
        if not pid or pid in seen or p.get("permanentlyClosed") or p.get("temporarilyClosed"):
            continue
        seen.add(pid)
        places.append({"name": p.get("title"), "category": p.get("categoryName"), "categories": p.get("categories") or [],
                       "website": p.get("website"), "rating": p.get("totalScore"), "reviews": p.get("reviewsCount") or 0,
                       "address": p.get("address"), "maps_url": p.get("url"), "place_id": pid})
    with ThreadPoolExecutor(8) as ex:
        for p, fb in zip(places, ex.map(lambda q: facebook_of(q["website"]), places)):
            p["facebook"] = fb
    return places, meta


def save(work: Path, places: list[dict]) -> Path:
    p = work / "competitors.json"
    p.write_text(json.dumps(places, indent=1, ensure_ascii=False), encoding="utf-8")
    return p
