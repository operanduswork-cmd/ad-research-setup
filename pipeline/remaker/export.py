"""Export a job for the dashboard: <job>/export/data.json (rows) + export/files/ (frames, storyboard, logo, video).

Rows match the dashboard tables: brand, source_ad, shots, generation. The dashboard's sync script uploads the
files to Vercel Blob and upserts the rows, so this module never needs network access or keys.
"""
from __future__ import annotations

import json
import re
import shutil
import time
from pathlib import Path

from . import brand as BR
from . import job as J
from .plan import en, shot_facts


def _yt_id(url: str) -> str | None:
    m = re.search(r"(?:v=|youtu\.be/|shorts/)([A-Za-z0-9_-]{11})", url or "")
    return m.group(1) if m else None


def _slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", (s or "").lower()).strip("-")


def run(job: Path) -> int:
    job = job.resolve()
    data = J.load(job)
    out = job / "out" / "ref"
    b = json.loads((out / "breakdown.json").read_text(encoding="utf-8"))
    ex = job / "export"
    if ex.exists():
        shutil.rmtree(ex)
    files_dir = ex / "files"
    files_dir.mkdir(parents=True)
    files: list[dict] = []

    def add(src: Path, key: str) -> str | None:
        if not src.is_file():
            return None
        dst = files_dir / key
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(src, dst)
        files.append({"key": key, "local": str(dst.relative_to(ex)), "bytes": dst.stat().st_size})
        return key

    # A scouted (campaign) ad is keyed by its job folder (<campaign>-<meta ad id>): the video file is named after the
    # advertiser's page, so two ads from one advertiser would otherwise overwrite each other's source_ads + shots rows.
    if (data.get("competitor_ad") or {}).get("ad_id"):
        ad_id = _slug(job.name)
    else:
        ad_id = _slug(Path(data.get("video", "")).stem or job.name)
    speech = [l for l in (b.get("speech") or {}).get("lines", []) if (l.get("text") or "").strip()]
    facts = {s["id"]: s for s in shot_facts(b)}
    shots = []
    for s in b["shots"]:
        r = s.get("review") or {}
        sid = s["id"]
        shots.append({
            "ad_id": ad_id, "shot_id": sid, "idx": s["index"], "start": round(s["start"], 2), "end": round(s["end"], 2),
            "label": s["base"]["label"], "label_text": s["base"].get("label_zh") if b.get("lang") == "en" else s["base"]["label"],
            "confidence": round(float(s["base"].get("confidence") or 0), 3),
            "tool_label": max(((s.get("deterministic") or {}).get("probs") or {"": 0}).items(), key=lambda kv: kv[1])[0] or None,
            "decided_by": s["base"].get("decided_by"),
            "description": r.get("description", ""), "evidence": r.get("evidence", []),
            "role": (r.get("narrative") or {}).get("role", ""), "point": (r.get("narrative") or {}).get("point", ""),
            "camera": facts[sid]["camera"], "light": facts[sid]["light"],
            "said": " ".join(l["text"] for l in speech if l["start"] < s["end"] and l["end"] > s["start"]),
            "frame_first": add(out / "shots" / f"{sid}_first.jpg", f"ads/{ad_id}/{sid}_first.jpg"),
            "frame_last": add(out / "shots" / f"{sid}_last.jpg", f"ads/{ad_id}/{sid}_last.jpg"),
            "sheet": add(out / "shots" / f"{sid}.jpg", f"ads/{ad_id}/{sid}_sheet.jpg"),
        })
    summ = b.get("summary") or {}
    story = b.get("review_story") or {}
    source_ad = {
        "id": ad_id, "url": data.get("source"), "youtube_id": _yt_id(data.get("source", "")), "brand": data.get("brand"),
        "niche": data.get("niche"), "duration": round(float(summ.get("duration") or 0), 2), "shot_count": len(shots),
        "verdict": summ.get("verdict", ""), "mix": summ.get("production_mix"),
        "tempo_bpm": (b.get("audio") or {}).get("tempo_bpm"),
        "story_summary": story.get("summary", ""), "hook": story.get("hook", ""), "highlights": story.get("highlights", []),
        "cast": {k: v for k, v in (b.get("review_cast") or {}).items() if k != "by"},
        "script": [{"start": l["start"], "end": l["end"], "text": l["text"]} for l in speech],
        "storyboard": add(out / "storyboard.jpg", f"ads/{ad_id}/storyboard.jpg"),
        "video": add(Path(data["video"]), f"ads/{ad_id}/source.mp4") if data.get("video") else None,
        "reviewed_by": ((b.get("analysis") or {}).get("review") or {}).get("by"),
    }

    brand_row, generation = None, None
    brief_p = job / "brief.json"
    if brief_p.is_file():
        brief = json.loads(brief_p.read_text(encoding="utf-8"))
        slug = brief.get("brand_kit") or _slug(brief.get("business_name", ""))
        if brief.get("brand_kit"):
            kit = BR.load(slug)
            logo = kit["look"].get("logo")
            brand_row = {"id": slug, "name": kit["identity"]["name"], "demo": bool(kit.get("demo")),
                         "niche": kit["identity"].get("niche"), "country": kit["identity"].get("country"),
                         "kit": {k: v for k, v in kit.items() if not k.startswith("_")},
                         "logo": add(Path(kit["_dir"]) / logo, f"brands/{slug}/{Path(logo).name}") if logo else None}
        else:
            brand_row = {"id": slug, "name": brief.get("business_name"), "demo": bool(brief.get("demo")),
                         "niche": None, "country": brief.get("country"), "kit": {"brief": brief}, "logo": None}
        rw = json.loads((job / "rewrite.json").read_text(encoding="utf-8")) if (job / "rewrite.json").is_file() else None
        plan = json.loads((job / "plan.json").read_text(encoding="utf-8")) if (job / "plan.json").is_file() else None
        desc_p = job / "description.txt"
        final = add(job / "final.mp4", f"generations/{job.name}/final.mp4")
        add(job / "compare.mp4", f"generations/{job.name}/compare.mp4")
        clips = [add(p, f"generations/{job.name}/clips/{p.name}") for p in sorted((job / "clips").glob("*.mp4"))] if (job / "clips").is_dir() else []
        gen_frames = [add(p, f"generations/{job.name}/frames/{p.name}") for p in sorted((job / "frames").glob("*.*"))] if (job / "frames").is_dir() else []
        generation = {
            "id": job.name, "brand_id": slug, "ad_id": ad_id,
            "steps": {k: ("done" if v in ("completed", "done") else v) for k, v in data.get("steps", {}).items()},
            "status": "final" if final else ("plan" if plan else ("rewrite" if rw else "reviewed")),
            "script": [{"start": l["start"], "end": l["end"], "source": l["source"], "text": l["text"]} for l in (rw or {}).get("lines", [])],
            "captions": [{"t0": c["t0"], "t1": c["t1"], "kind": c["kind"], "source": c["source"], "text": c.get("text"), "skip": bool(c.get("skip"))}
                         for c in (rw or {}).get("cues", [])],
            "plan": plan, "description": desc_p.read_text(encoding="utf-8") if desc_p.is_file() else None,
            "final_video": final, "clips": [c for c in clips if c], "frames": [f for f in gen_frames if f],
            "models": sorted({c.get("model") for c in data.get("calls", []) if c.get("model")}),
            "calls": data.get("calls", []),
        }
        if plan:
            for s in plan["shots"]:
                if s.get("reference_thumb"):
                    s["reference_thumb"] = f"ads/{ad_id}/{s['id']}_first.jpg"

    rows = {"exported_at": time.strftime("%Y-%m-%dT%H:%M:%S"), "job": job.name, "brand": brand_row,
            "source_ad": source_ad, "shots": shots, "generation": generation, "files": files}
    (ex / "data.json").write_text(json.dumps(rows, indent=1, ensure_ascii=False), encoding="utf-8")
    mb = sum(f["bytes"] for f in files) / 1e6
    print(f"Exported {job.name}: ad {ad_id} ({len(shots)} shots), brand {brand_row and brand_row['id']}, "
          f"generation {'yes' if generation else 'no'}, {len(files)} files ({mb:.1f} MB) -> {ex}")
    return 0
