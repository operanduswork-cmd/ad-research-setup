"""Export a scouted campaign for the dashboard: campaigns/<slug>/export/data.json + files/ (frame strips, videos).

  python -m remaker sync-campaign campaigns/<slug>.json      export, then push (sync.push)

Rows: one `campaigns` row (config, profile, stats, the ad you want) and one `scout_ads` row per watched ad (list,
scores, reasons, and the full ranked item in `data` for the worker), plus one "unscored" row per relevant ad the
scout didn't watch (relevant.json, from `python -m remaker backfill`). Every ad with a local mp4 / strip gets it
uploaded, because Meta's fbcdn links expire.
"""
from __future__ import annotations

import json
import shutil
import subprocess
import time
from pathlib import Path

from . import discover as D

LISTS = ("remake", "steal_hook", "steal_look", "skipped")
# The dashboard's private Blob store is 1 GB on Vercel Hobby: videos go up as small web copies (max 480 px on the short
# side, CRF 32 capped at 380 kb/s, 64 kb/s audio, faststart), typically 0.5-1 MB instead of ~3 MB. The originals stay in the job folders.
SMALL_OVER = 1_200_000


def web_copy(src: Path, dest: Path) -> bool:
    """Write a small browser copy of src to dest. False if ffmpeg fails (then the original is copied)."""
    vf = "scale='if(gt(iw,ih),-2,min(480,iw))':'if(gt(iw,ih),min(480,ih),-2)'"
    cmd = ["ffmpeg", "-v", "error", "-y", "-i", str(src), "-vf", vf, "-c:v", "libx264", "-preset", "veryfast",
           "-crf", "32", "-maxrate", "380k", "-bufsize", "760k", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "64k", "-movflags", "+faststart", str(dest)]
    try:
        ok = subprocess.run(cmd, capture_output=True, timeout=300).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        ok = False
    return ok and dest.is_file() and 0 < dest.stat().st_size < src.stat().st_size


def run(campaign_path: Path) -> Path:
    c = D.load_campaign(campaign_path)
    work = D.folder(c)
    ranked = json.loads((work / "ranked.json").read_text(encoding="utf-8"))
    prof = json.loads((work / "profile.json").read_text(encoding="utf-8")) if (work / "profile.json").is_file() else {}
    ex = work / "export"
    if ex.exists():
        shutil.rmtree(ex)
    (ex / "files").mkdir(parents=True)
    files: list[dict] = []

    def add(src: Path, key: str) -> str | None:
        if not src.is_file():
            return None
        local = f"files/{key.replace('/', '__')}"
        dest = ex / local
        if not (src.suffix == ".mp4" and src.stat().st_size > SMALL_OVER and web_copy(src, dest)):
            shutil.copy2(src, dest)
        files.append({"key": key, "local": local, "bytes": dest.stat().st_size})
        return key

    rows = []

    def row(a: dict, lst: str, rank: int, verdict: str | None) -> dict:
        base = f"scout/{c['slug']}/{a['ad_id']}"
        strip = add(work / "frames" / f"{a['ad_id']}.jpg", f"{base}.jpg")
        video = add(work / "videos" / f"{a['ad_id']}.mp4", f"{base}.mp4")
        item = {k: v for k, v in a.items() if k not in ("video",)}  # local paths don't travel
        return {
            "campaign": c["slug"], "ad_id": a["ad_id"], "list": lst, "rank": rank, "page": a.get("page"),
            "market": a.get("market"), "days": a.get("days"), "versions": a.get("variants"),
            "live_ads": a.get("page_live_ads"), "seconds": a.get("seconds"),
            "shape": f"{a.get('w')}x{a.get('h')}" if a.get("w") else None, "cta": a.get("cta"),
            "body": a.get("body"), "transcript": a.get("transcript"), "library_url": a.get("library_url"),
            "strip": strip, "video": video, "judge": a.get("judge"), "score": a.get("score"),
            "verdict": verdict, "data": item,
        }

    for lst in LISTS:
        for rank, a in enumerate(ranked.get(lst, []), 1):
            rows.append(row(a, lst, rank, a.get("verdict")))
    # relevant ads the scout didn't watch (python -m remaker backfill): no scorecard, ranked after the watched ones
    seen = {r["ad_id"] for r in rows}
    rel_p = work / "relevant.json"
    extra = [a for a in (json.loads(rel_p.read_text(encoding="utf-8")) if rel_p.is_file() else []) if a["ad_id"] not in seen]
    for i, a in enumerate(extra, 1):
        rows.append(row(dict(a, judge=None, score=None), "unscored", len(seen) + i, a.get("text_why") or None))
    camp = {"slug": c["slug"], "brand_id": c["brand"], "niche": c.get("niche"), "country": c["country"],
            "objective": c.get("objective"), "ad_wanted": c.get("ad_wanted"), "config": c, "profile": prof,
            "stats": ranked.get("stats", {})}
    data = {"kind": "campaign", "exported_at": time.strftime("%Y-%m-%dT%H:%M:%S"), "campaign": camp,
            "scout_ads": rows, "files": files}
    (ex / "data.json").write_text(json.dumps(data, indent=1, ensure_ascii=False, default=str), encoding="utf-8")
    mb = sum(f["bytes"] for f in files) / 1e6
    print(f"Exported campaign {c['slug']}: {len(rows)} ads, {len(files)} files ({mb:.1f} MB) -> {ex}")
    return ex
