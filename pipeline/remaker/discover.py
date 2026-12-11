"""Regenerator scout: campaign -> ads from anyone running the kind of ad we want to make -> drafts.

  python -m remaker discover campaigns/<slug>.json [--refresh]   find, filter, watch, rank -> report.html
  python -m remaker drafts   campaigns/<slug>.json [--top N]     remake list -> reverse engineer + rewrite + plan

Pipeline. Ads come only from Meta's Ad Library (Apify, each run hard-capped); the rest is local or on the
owner's Claude subscription. We look for anyone running this kind of ad, not just competitors.
  1 profile     Claude turns the campaign + brand kit into what counts / doesn't, 12-15 keywords, big brands
  2 home sweep  exact-phrase keywords + brand names, active video ads, home country
  3 abroad      the top keywords in other English-speaking markets (what works abroad works here)
  4 text judge  Claude scores every ad 0-3 against the profile
  5 snowball    advertisers that passed: their other video ads (many live versions = it's working)
  6 local       OPTIONAL ("local_competitors": true): Google Maps businesses in the city -> their pages' ads
  7 watch       download, hook frames + strip + transcript, Claude scores fit-to-our-ad, hook, offer, CTA, mute...
  8 rank        three lists, never padded: "remake", "steal the hook", "steal the look"

Meta shows no results for commercial ads and, outside the EU, only ads that are live now. "Proof it worked" =
days running, versions, and how many ads the advertiser keeps live. The impressions sort was tested on
23 Nov 2026 and does not change the order, so it isn't used.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from . import env
from . import job as J
from . import judge as JG

from .paths import CAMPAIGNS, RUNS
ADS_ACTOR = "curious_coder~facebook-ads-library-scraper"  # pay per ad, $0.00075 each (checked 23 Nov 2026)
PRICE_PER_AD = 0.00075
API = "https://api.apify.com/v2"


# ---------- campaign ----------

def load_campaign(path: Path) -> dict:
    c = json.loads(path.read_text(encoding="utf-8"))
    for k in ("slug", "brand", "country"):
        if not c.get(k):
            raise SystemExit(f"{path}: campaign needs '{k}'")
    return c


def folder(c: dict) -> Path:
    d = CAMPAIGNS / c["slug"]
    d.mkdir(parents=True, exist_ok=True)
    return d


# ---------- Apify ----------

def _apify(method: str, path: str, body: dict | None = None, timeout: float = 120):
    token = env.need("APIFY_KEY")["APIFY_KEY"]
    req = urllib.request.Request(API + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        raise SystemExit(f"Apify {method} {path.split('?')[0]} -> {e.code}: {e.read().decode('utf-8', 'replace')[:400]}")


_FLOORS: dict[str, float] = {}


def charge_floor(actor: str) -> float:
    """Some actors refuse runs whose maxTotalChargeUsd is below their minimum (Google Maps: $0.50)."""
    if actor not in _FLOORS:
        try:
            pi = (_apify("GET", f"/acts/{actor}")["data"].get("pricingInfos") or [{}])[-1]
            _FLOORS[actor] = float(pi.get("minimalMaxTotalChargeUsd") or 0)
        except SystemExit:
            _FLOORS[actor] = 0.0
    return _FLOORS[actor]


def account_usage() -> float | None:
    try:
        return round(_apify("GET", "/users/me/limits")["data"]["current"]["monthlyUsageUsd"], 4)
    except Exception:
        return None


class Budget:
    """One campaign's Apify cap, split across steps. Every run also carries maxTotalChargeUsd."""

    def __init__(self, cap: float, work: Path):
        self.cap, self.spent, self.log = cap, 0.0, work / "apify_runs.json"
        prof = work / "profile.json"  # a resumed run counts what this pass already spent
        if prof.is_file() and self.log.is_file():
            since = time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(prof.stat().st_mtime))
            self.spent = round(sum(r.get("est_usd", 0) for r in json.loads(self.log.read_text(encoding="utf-8"))
                                   if r.get("label") and r.get("time", "") >= since), 4)

    def allow(self, step_cap: float) -> float:
        return round(max(0.0, min(step_cap, self.cap - self.spent)), 4)

    def record(self, meta: dict) -> None:
        self.spent += meta["est_usd"]
        old = json.loads(self.log.read_text(encoding="utf-8")) if self.log.is_file() else []
        self.log.write_text(json.dumps(old + [meta], indent=1), encoding="utf-8")


BUDGET: Budget | None = None


def run_actor(actor: str, body: dict, cap_usd: float, price: float, label: str) -> tuple[list[dict], dict]:
    if cap_usd < 0.005:
        print(f"  {label}: skipped, campaign Apify cap reached")
        return [], {"label": label, "skipped": True, "est_usd": 0.0}
    # The run cap can't go below the actor's minimum; the real spend is bounded by the result limit in `body`.
    # The ads actor also turns maxTotalChargeUsd into "maximum charged results" and refuses fewer than 10.
    run_cap = max(cap_usd, charge_floor(actor), 12 * price + 0.005)
    run = _apify("POST", f"/acts/{actor}/runs?maxTotalChargeUsd={run_cap:.4f}&waitForFinish=60", body)["data"]
    while run["status"] in ("READY", "RUNNING"):
        run = _apify("GET", f"/actor-runs/{run['id']}?waitForFinish=60")["data"]
    items = _apify("GET", f"/datasets/{run['defaultDatasetId']}/items?clean=true&format=json", timeout=300)
    meta = {"label": label, "actor": actor, "run_id": run["id"], "status": run["status"], "items": len(items),
            "cap_usd": cap_usd, "est_usd": round(len(items) * price + 0.00005, 4),
            "charged_events": run.get("chargedEventCounts"), "time": time.strftime("%Y-%m-%d %H:%M:%S")}
    if BUDGET:
        BUDGET.record(meta)
    print(f"  {label}: {len(items)} results, about ${meta['est_usd']:.3f} (cap ${cap_usd:.2f})")
    return items, meta


def library_url(country: str, keyword: str | None = None, page_id: str | None = None) -> str:
    q = {"active_status": "active", "ad_type": "all", "country": country, "media_type": "video"}
    if keyword:
        q.update({"q": f'"{keyword}"', "search_type": "keyword_exact_phrase"})
    if page_id:
        q.update({"view_all_page_id": page_id, "search_type": "page"})
    return "https://www.facebook.com/ads/library/?" + urllib.parse.urlencode(q)


def keyword_sweep(keywords: list[str], country: str, per_kw: int, cap: float, src: str) -> list[dict]:
    urls = [{"url": library_url(country, keyword=k)} for k in keywords]
    body = {"urls": urls, "count": per_kw * len(urls), "limitPerSource": per_kw}
    items, _ = run_actor(ADS_ACTOR, body, BUDGET.allow(cap), PRICE_PER_AD, f"{src} ({len(keywords)} keywords, {country})")
    for it in items:
        it["_source"], it["_country"] = src, country
    return items


def page_ads(urls: list[str], country: str, per_page: int, cap: float, src: str, status: str = "active") -> list[dict]:
    if not urls:
        return []
    # the actor refuses runs whose "count" (maximum charged results) is under 10; limitPerSource still bounds each URL
    body = {"urls": [{"url": u} for u in urls], "count": max(10, per_page * len(urls)), "limitPerSource": per_page,
            "scrapePageAds.activeStatus": status, "scrapePageAds.countryCode": country}
    items, _ = run_actor(ADS_ACTOR, body, BUDGET.allow(cap), PRICE_PER_AD, f"{src} ({len(urls)} pages)")
    for it in items:
        it["_source"], it["_country"] = src, country
    return items


def cached(path: Path, refresh: bool, make):
    if path.is_file() and not refresh:
        return json.loads(path.read_text(encoding="utf-8"))
    data = make()
    path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    return data


# ---------- normalise ----------

def normalise(x: dict, now: float) -> dict | None:
    s = x.get("snapshot") or {}
    vids = (s.get("videos") or []) + [c for c in (s.get("cards") or []) if c.get("video_hd_url") or c.get("video_sd_url")]
    v = next((v for v in vids if v.get("video_hd_url") or v.get("video_sd_url")), None)
    if not x.get("ad_archive_id") or not x.get("start_date"):
        return None
    body = (s.get("body") or {}).get("text") or ""
    return {
        "ad_id": str(x["ad_archive_id"]), "collation_id": str(x.get("collation_id") or x["ad_archive_id"]),
        "page_id": str(x.get("page_id")), "page": x.get("page_name") or s.get("page_name") or "",
        "page_url": s.get("page_profile_uri") or "", "categories": [c for c in (s.get("page_categories") or []) if c],
        "days": round((now - x["start_date"]) / 86400), "started": (x.get("start_date_formatted") or "")[:10],
        "variants": int(x.get("collation_count") or 1), "source": x.get("_source", ""), "country": x.get("_country", ""),
        "input_url": x.get("url", ""), "title": s.get("title") or "", "body": body[:600], "template": "{{" in body,
        "cta": s.get("cta_text") or "", "cta_type": s.get("cta_type") or "", "likes": s.get("page_like_count"), "link": s.get("link_url") or "", "platforms": x.get("publisher_platform") or [],
        "video_url": (v or {}).get("video_hd_url") or (v or {}).get("video_sd_url"), "thumb": (v or {}).get("video_preview_image_url"),
        "library_url": x.get("ad_library_url") or f"https://www.facebook.com/ads/library/?id={x['ad_archive_id']}",
    }


def build(items: list[dict], local_pages: set[str]) -> tuple[list[dict], dict[str, str]]:
    now, ads, ids = time.time(), [], set()
    for x in items:
        a = normalise(x, now)
        if a and a["ad_id"] not in ids:
            ids.add(a["ad_id"])
            ads.append(a)
    live: dict[str, set] = {}
    for a in ads:
        live.setdefault(a["page_id"], set()).add(a["collation_id"])
    for a in ads:
        a["page_live_ads"] = len(live[a["page_id"]])
        a["local"] = a["page_id"] in local_pages
    ads.sort(key=lambda a: (a["days"], a["variants"]), reverse=True)  # keep the longest-running version of a set
    return JG.hard_filter(ads)


def _fb_key(u: str) -> str:
    return re.sub(r"^https?://(www\.|m\.|business\.)?", "", (u or "").lower()).rstrip("/")


# ---------- media (download once, reused by drafts) ----------

def media(ads: list[dict], work: Path, refresh: bool, speech: bool = True) -> list[dict]:
    vdir, fdir = work / "videos", work / "frames"
    vdir.mkdir(exist_ok=True)
    fdir.mkdir(exist_ok=True)
    cache_p = work / "media.json"
    cache = json.loads(cache_p.read_text(encoding="utf-8")) if cache_p.is_file() and not refresh else {}
    out = []
    for a in ads:
        m = cache.get(a["ad_id"])
        video = vdir / f"{a['ad_id']}.mp4"
        if not m:
            try:
                if not video.is_file():
                    urllib.request.urlretrieve(a["video_url"], video)
                m = JG.probe(video)
                if m["seconds"]:
                    JG.strip(video, m["seconds"], fdir / f"{a['ad_id']}.jpg")
                    if speech:
                        m.update(JG.speech(video))
            except Exception as e:  # expired link, broken file
                m = {"error": str(e)[:200], "seconds": 0}
            cache[a["ad_id"]] = m
            cache_p.write_text(json.dumps(cache, indent=1, ensure_ascii=False), encoding="utf-8")
        out.append(dict(a, video=str(video), **{k: v for k, v in m.items() if k != "error"}, media_error=m.get("error")))
    return out


def shortlist(passing: list[dict], n: int, home_min: int) -> list[dict]:
    """Best-first, max 2 per advertiser, with at least `home_min` slots for home-market ads so new local ads
    aren't crowded out by long-running ads from abroad. `passing` must already be sorted best-first."""
    def pick(pool: list[dict], limit: int, out: list[dict], per: dict) -> None:
        for a in pool:
            if len(out) >= limit:
                return
            if a in out or per.get(a["page_id"], 0) >= 2:
                continue
            per[a["page_id"]] = per.get(a["page_id"], 0) + 1
            out.append(a)

    out: list[dict] = []
    per: dict[str, int] = {}
    pick([a for a in passing if a.get("market", "home") == "home"], home_min, out, per)
    pick(passing, n, out, per)
    return out


# ---------- relevant ads ----------

def _judged(c: dict, work: Path, items: list[dict], local_pages: set[str], prof: dict | None
            ) -> tuple[list[dict], dict[str, dict], list[dict]]:
    """items -> (ads after hard filters, text verdicts, ads with match >= 2 tagged with market).

    With `prof`, ads not judged yet go to Claude (judge.text_judge). Without it only text_judge.json is read:
    no Claude call, and unjudged ads don't count as relevant."""
    ads, _ = build(items, local_pages)
    if prof is not None:
        text = JG.text_judge(ads, prof, work)
    else:
        p = work / "text_judge.json"
        text = json.loads(p.read_text(encoding="utf-8")) if p.is_file() else {}
    passing = [a for a in ads if text.get(a["ad_id"], {}).get("match", 0) >= 2]
    for a in passing:
        a["market"] = "home" if a["country"] == c["country"] else a["country"]
    return ads, text, passing


def _read(p: Path) -> list[dict]:
    return json.loads(p.read_text(encoding="utf-8")) if p.is_file() else []


def relevant(c: dict, work: Path, prof: dict | None = None) -> list[dict]:
    """The relevant ads (text-judge match >= 2) from a finished scout's cached Ad Library results.
    prof=None never calls Claude: it reads text_judge.json only."""
    items = _read(work / "meta_home.json") + _read(work / "meta_abroad.json") + _read(work / "snowball_ads.json")
    local_items: list[dict] = []
    if c.get("local_competitors") and c.get("city"):
        local_items = _read(work / "local_ads.json")
    local_pages = {str(it.get("page_id")) for it in local_items if it.get("ad_archive_id")}
    return _judged(c, work, items + local_items, local_pages, prof)[2]


# ---------- backfill: every relevant ad gets its video, strip and transcript ----------

LISTS = ("remake", "steal_hook", "steal_look", "skipped")


def url_expired(url: str | None, margin_s: float = 3600) -> bool:
    """fbcdn links carry oe=<hex unix time> = when they stop working. No link = expired; no oe = assume fine."""
    if not url:
        return True
    m = re.search(r"[?&]oe=([0-9A-Fa-f]+)", url)
    return bool(m) and int(m.group(1), 16) < time.time() + margin_s


def _fresh_links(ads: list[dict], items: list[dict]) -> int:
    """Copy unexpired video links from Ad Library items (matched by ad id) onto ads. Returns how many got one."""
    now, fresh = time.time(), {}
    for it in items:
        n = normalise(it, now)
        if n and not url_expired(n.get("video_url")):
            fresh[n["ad_id"]] = n
    for a in ads:
        if a["ad_id"] in fresh:
            f = fresh[a["ad_id"]]
            a.update(video_url=f["video_url"], thumb=f.get("thumb") or a.get("thumb"))
    return sum(1 for a in ads if a["ad_id"] in fresh)


def backfill(campaign_path: Path, refresh_media: bool = False, limit: int | None = None, dry_run: bool = False) -> int:
    """Relevant ads the scout didn't watch -> video + frame strip + transcript (no Claude scorecard) -> relevant.json.

    Ads with no local mp4 and an expired Meta link get a fresh link from the Ad Library (Apify, by advertiser page, capped by
    the campaign budget, at most $0.15 here). refresh_media redoes strip + transcript for ads already done.
    limit fetches at most N ads from Apify. dry_run prints what would be fetched and spends nothing."""
    global BUDGET
    c = load_campaign(campaign_path)
    work = folder(c)
    ranked = json.loads((work / "ranked.json").read_text(encoding="utf-8")) if (work / "ranked.json").is_file() else {}
    watched = {a["ad_id"] for k in LISTS for a in ranked.get(k, [])}
    text_p = work / "text_judge.json"
    text = json.loads(text_p.read_text(encoding="utf-8")) if text_p.is_file() else {}
    passing = relevant(c, work)
    passing.sort(key=lambda a: (text[a["ad_id"]]["match"], JG.proof(a)), reverse=True)
    todo = [a for a in passing if a["ad_id"] not in watched]
    # Big niches find hundreds of relevant ads: show the most relevant ones (passing is sorted best first), so a scout
    # stays well inside the cloud's time limit and the dashboard stays fast. "show_unscored" in the campaign overrides.
    keep = int(c.get("show_unscored", 60))
    if len(todo) > keep:
        print(f"{len(todo)} relevant ads not watched; showing the top {keep}")
        todo = todo[:keep]
    fresh_p = work / "backfill_ads.json"
    _fresh_links(todo, _read(fresh_p))  # links an earlier backfill already paid for
    vdir = work / "videos"
    need = [a for a in todo if not (vdir / f"{a['ad_id']}.mp4").is_file() and url_expired(a.get("video_url"))]
    fetch = need[:limit] if limit is not None else need
    BUDGET = Budget(float(c.get("apify_cap_usd", 0.5)), work)
    allow = BUDGET.allow(0.15)
    print(f"{len(passing)} relevant ads, {len(watched)} watched, {len(todo)} not watched; "
          f"{len(need)} need a fresh video link, fetching {len(fetch)}")
    print(f"Apify: at most ${allow:.3f} (step cap $0.15, campaign cap ${BUDGET.cap:.2f}, already spent ${BUDGET.spent:.3f}); "
          f"about ${len(fetch) * PRICE_PER_AD:.3f} for {len(fetch)} ads")
    if dry_run:
        for a in fetch:
            print(f"  would fetch {a['ad_id']}  [{a['country']}] {a['page'][:40]}")
        return 0

    spent0 = BUDGET.spent
    if fetch:
        # The ads actor returns nothing for ?id=<ad> links (tested 4 Dec 2026), so fetch each advertiser's ads
        # (active and stopped, up to PER_PAGE) and keep the ones we need. Most pages run only a handful of ads.
        PER_PAGE = 30
        by_cc: dict[str, set[str]] = {}
        for a in fetch:
            by_cc.setdefault(a["country"] or c["country"], set()).add(str(a["page_id"]))
        got: list[dict] = []
        for cc, pids in sorted(by_cc.items()):
            urls = [library_url(cc, page_id=p) for p in sorted(pids)]
            left = allow - (BUDGET.spent - spent0)  # this step's $0.15 across all countries
            cap = min(left, max(len(urls) * PER_PAGE * PRICE_PER_AD * 1.2, 0.005))
            got += page_ads(urls, cc, PER_PAGE, cap, f"backfill:{cc}", status="all")
        fresh_p.write_text(json.dumps(_read(fresh_p) + got, ensure_ascii=False), encoding="utf-8")  # paid for: keep
        n = _fresh_links(fetch, got)
        print(f"  fresh video links for {n}/{len(fetch)}")

    # media() never retries a cached entry: drop errors (and everything for refresh_media) for these ads only.
    # Never media(refresh=True): that starts from an empty cache and overwrites media.json.
    cache_p = work / "media.json"
    if cache_p.is_file():
        cache = json.loads(cache_p.read_text(encoding="utf-8"))
        ids = {a["ad_id"] for a in todo}
        keep = {k: v for k, v in cache.items() if k not in ids or not (refresh_media or v.get("error"))}
        if len(keep) != len(cache):
            cache_p.write_text(json.dumps(keep, indent=1, ensure_ascii=False), encoding="utf-8")
    later = {a["ad_id"] for a in need[len(fetch):]}  # over --limit: no point trying an expired link
    go = [a for a in todo if a["ad_id"] not in later]
    print(f"Downloading + strips + transcripts for {len(go)} ads...")
    got_media = {a["ad_id"]: a for a in media(go, work, False, speech=False)}  # unscored ads: no transcript (slow, unused)
    done = [got_media.get(a["ad_id"]) or dict(a, media_error="video link expired, not fetched yet") for a in todo]
    out = []
    for a in done:
        t = text.get(a["ad_id"], {})
        out.append(dict(a, match=t.get("match"), service=t.get("service", ""), text_why=t.get("why", ""),
                        proof=JG.proof(a)))
    (work / "relevant.json").write_text(json.dumps(out, indent=1, ensure_ascii=False), encoding="utf-8")
    ok = sum(1 for a in out if not a.get("media_error"))
    print(f"relevant.json: {len(out)} ads not watched, {ok} with video, {len(out) - ok} failed to download")
    print(f"Apify this backfill: about ${BUDGET.spent - spent0:.3f}")
    return 0


# ---------- discover ----------

def discover(campaign_path: Path, refresh: bool = False) -> int:
    from . import brand as B
    from . import competitors as CP
    from . import scout_report as SR
    global BUDGET
    c = load_campaign(campaign_path)
    work = folder(c)
    BUDGET = Budget(float(c.get("apify_cap_usd", 0.5)), work)
    usage0 = account_usage()
    home = c["country"]
    markets = [m for m in c.get("markets", ["IE", "US", "AU", "CA"]) if m != home]

    print("1. Match profile (Claude)...")
    prof = JG.profile(c, B.load(c["brand"]), work, refresh)
    kws = prof["keywords"][: int(c.get("max_keywords", 14))]
    brands = prof.get("brands", [])[:6]
    print(f"   service: {prof['service']}\n   keywords: {', '.join(kws)}\n   brands: {', '.join(brands)}")

    print(f"2. Meta Ad Library, {home}: {len(kws)} keywords + {len(brands)} brand names...")
    home_items = cached(work / "meta_home.json", refresh, lambda: (
        keyword_sweep(kws, home, int(c.get("per_keyword", 20)), 0.15, f"keywords:{home}")
        + keyword_sweep(brands, home, 10, 0.04, f"brands:{home}")))

    n_abroad = int(c.get("abroad_keywords", 6))
    print(f"3. Meta Ad Library abroad ({', '.join(markets) or 'none'}): top {n_abroad} keywords...")
    abroad_items = cached(work / "meta_abroad.json", refresh, lambda: sum(
        (keyword_sweep(kws[:n_abroad], m, 12, 0.20 / max(len(markets), 1), f"keywords:{m}") for m in markets), []))

    print("4. Text judge (Claude)...")
    ads, _ = build(home_items + abroad_items, set())
    text = JG.text_judge(ads, prof, work)
    ok = [a for a in ads if text.get(a["ad_id"], {}).get("match", 0) >= 2]
    best = {}
    for a in ok:  # snowball the advertisers with the strongest proof first
        best[a["page_id"]] = max(best.get(a["page_id"], 0), JG.proof(a))
    pages = sorted(best, key=best.get, reverse=True)[: int(c.get("snowball_pages", 20))]
    print(f"   {len(ads)} ads, {len(ok)} relevant, from {len(best)} advertisers")

    print(f"5. Snowball: other video ads from the top {len(pages)} advertisers...")
    country_of = {a["page_id"]: a["country"] for a in ok}
    snow_items = cached(work / "snowball_ads.json", refresh, lambda: sum(
        (page_ads([library_url(cc, page_id=p) for p in pages if country_of.get(p) == cc], cc, 6,
                  0.09 * sum(1 for p in pages if country_of.get(p) == cc) / max(len(pages), 1), f"snowball:{cc}")
         for cc in sorted({country_of[p] for p in pages})), []))

    places, local_items = [], []
    if c.get("local_competitors") and c.get("city"):
        print(f"6. Local businesses (Google Maps, {c['city']})...")
        cp = work / "competitors.json"
        if cp.is_file() and not refresh:
            places = json.loads(cp.read_text(encoding="utf-8"))
        else:
            places, _ = CP.maps(run_actor, c, prof, BUDGET.allow(0.25), int(c.get("maps_per_term", 20)))
            CP.save(work, places)
        fb = [p["facebook"] for p in places if p.get("facebook")]
        local_items = cached(work / "local_ads.json", refresh, lambda: page_ads(fb, home, 10, 0.05, "local"))
    else:
        print("6. Local businesses: off (set \"local_competitors\": true to add them)")
    local_pages = {str(it.get("page_id")) for it in local_items if it.get("ad_archive_id")}

    all_items = home_items + abroad_items + snow_items + local_items
    ads, text, passing = _judged(c, work, all_items, local_pages, prof)
    if places:
        by_url: dict[str, list] = {}
        for it in local_items:
            by_url.setdefault(_fb_key(it.get("url", "")), []).append(it)
        for p in places:
            mine = [m for m in (normalise(it, time.time()) for it in by_url.get(_fb_key(p.get("facebook") or ""), [])) if m]
            p["ads_live"], p["longest_days"] = len(mine), max((m["days"] for m in mine), default=0)
        CP.save(work, places)

    n_watch = int(c.get("watch", 20))
    passing.sort(key=lambda a: (text[a["ad_id"]]["match"], JG.proof(a)), reverse=True)
    short = shortlist(passing, n_watch, int(c.get("home_watch", 8)))
    print(f"7. Watching the top {len(short)} (download, hook frames, transcript, Claude scorecard)...")
    short = media(short, work, refresh)
    lo, hi = float(c.get("min_seconds", 8)), float(c.get("max_seconds", 90))
    watchable = [a for a in short if lo <= (a.get("seconds") or 0) <= hi]
    watch = JG.watch_judge(watchable, prof, work, work / "videos", wanted=JG.wanted_text(c))

    print("8. Rank...")
    ranked = JG.rank(watchable, text, watch, float(c.get("max_remake_seconds", 60)), campaign=c)
    usage1 = account_usage()
    stats = {"ads_found": len(all_items), "after_filters": len(ads), "relevant": len(passing),
             "relevant_home": sum(1 for a in passing if a["market"] == "home"),
             "relevant_abroad": sum(1 for a in passing if a["market"] != "home"),
             "advertisers": len({a["page_id"] for a in passing}), "watched": len(watchable),
             "markets": [home] + markets, "competitors": len(places),
             "competitors_advertising": sum(1 for p in places if p.get("ads_live")),
             "apify_est_usd": round(BUDGET.spent, 3),
             "apify_account_delta_usd": round(usage1 - usage0, 3) if usage0 is not None and usage1 is not None else None,
             "time": time.strftime("%Y-%m-%d %H:%M")}
    ranked["stats"] = stats
    (work / "ranked.json").write_text(json.dumps(ranked, indent=1, ensure_ascii=False), encoding="utf-8")
    rep = SR.render(work, c, prof, places, ranked)

    for key, title in (("remake", "REMAKE"), ("steal_hook", "STEAL THE HOOK"), ("steal_look", "STEAL THE LOOK")):
        print(f"\n{title} ({len(ranked[key])}):")
        for r in ranked[key]:
            print(f"  {r['page'][:30]:30} [{r['market']}] score {r['score']:.2f} fit {r['judge'].get('fit')}/5  {r['judge'].get('fit_why', '')[:110]}")
    print(f"\nScanned {stats['ads_found']} ads; {stats['relevant']} relevant ({stats['relevant_home']} {home}, "
          f"{stats['relevant_abroad']} abroad) from {stats['advertisers']} advertisers; watched {stats['watched']}.")
    print(f"Apify this run: about ${stats['apify_est_usd']:.3f}"
          + (f" (account meter moved ${stats['apify_account_delta_usd']:.3f})" if stats["apify_account_delta_usd"] is not None else ""))
    print(f"Report: {rep}")
    return 0


# ---------- drafts ----------

def _slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:40] or "ad"


def job_dir(c: dict, a: dict) -> Path:
    """Keyed by ad, never by rank: a new #1 must not inherit an old ad's breakdown/review/rewrite."""
    return RUNS / f"{c['slug']}-{a['ad_id']}"


def _step(name: str, fn, *args) -> bool:
    t0 = time.time()
    print(f"  - {name}...", flush=True)
    try:
        rc = fn(*args)
    except SystemExit as e:
        print(f"    {name} stopped: {e}")
        return False
    ok = not rc
    print(f"    {name} {'done' if ok else 'FAILED'} ({time.time() - t0:.0f}s)")
    return ok


def draft_one(c: dict, a: dict, on_step=None) -> Path:
    """One scouted ad -> job folder with rea breakdown, Claude review, brief, rewrite and plan. Free.

    Resumable: finished steps (breakdown.json, apply-review, rewrite.json) are skipped. Raises SystemExit on failure.
    on_step(name) is called before each step (the worker uses it for live progress)."""
    from . import brand as B
    from . import plan as P
    from . import review as R
    work = folder(c)
    jd = job_dir(c, a)
    jd.mkdir(parents=True, exist_ok=True)
    if (jd / "job.json").is_file() and (J.load(jd).get("competitor_ad") or {}).get("ad_id") not in (None, a["ad_id"]):
        raise SystemExit(f"{jd} belongs to a different ad; refusing to reuse its breakdown")
    video = jd / f"{_slug(a['page'])}.mp4"
    cached_v = work / "videos" / f"{a['ad_id']}.mp4"
    if not video.is_file():
        if cached_v.is_file():
            shutil.copy2(cached_v, video)
        else:
            urllib.request.urlretrieve(a["video_url"], video)
    data = J.load(jd) if (jd / "job.json").is_file() else {}
    data.update({"video": str(video), "source": a["library_url"], "brand": a["page"], "private": False,
                 "niche": c.get("niche", ""), "campaign": c["slug"],
                 "competitor_ad": {k: a.get(k) for k in ("ad_id", "page", "page_id", "library_url", "days", "judge", "score")}})
    J.save(jd, data)
    note = on_step or (lambda name: None)
    out = jd / "out" / "ref"
    if not (out / "breakdown.json").is_file():
        note("reverse engineer")

        def decompose() -> int:
            r = J.rv("decompose", str(video), "-o", str(out), "--no-vlm", "--lang", "en")
            (jd / "decompose.log").write_text(r.stdout + r.stderr, encoding="utf-8")
            return r.returncode
        if not _step("reverse engineer (decompose)", decompose):
            raise SystemExit("reverse engineering failed: see decompose.log")
    if data.get("steps", {}).get("apply-review") != "done":
        note("Claude review")
        if not _step("Claude review", R.run, jd):
            raise SystemExit("Claude review failed")
    B.write_brief(jd, c["brand"], c.get("product"))
    note("rewrite + plan")
    if not _step("rewrite + plan for " + c["brand"], P.run, jd):
        raise SystemExit("rewrite/plan failed")
    return jd


def drafts(campaign_path: Path, top: int | None = None) -> int:
    c = load_campaign(campaign_path)
    work = folder(c)
    ranked = json.loads((work / "ranked.json").read_text(encoding="utf-8"))
    pool = ranked["remake"] if isinstance(ranked, dict) else ranked
    want = top or int(c.get("drafts", 2))
    made = []
    for i, a in enumerate(pool[:want], 1):
        print(f"\n[{i}/{want}] {a['page']}  -> {job_dir(c, a)}")
        try:
            jd = draft_one(c, a)
        except SystemExit as e:
            print(f"  stopped: {e}")
            continue
        made.append({"job": str(jd), "advertiser": a["page"], "ad_id": a["ad_id"], "plan": str(jd / "plan.html")})
    (work / "drafts.json").write_text(json.dumps(made, indent=1, ensure_ascii=False), encoding="utf-8")
    print(f"\n{len(made)} draft(s) ready:")
    for m in made:
        print(f"  {m['advertiser']}: {m['plan']}")
    return 0 if made else 1
