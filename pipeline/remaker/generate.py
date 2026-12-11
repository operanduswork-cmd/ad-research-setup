"""Step 8: start frame (image model) -> clip (video model) for each generated shot, on Higgsfield.

Without --yes this only prints the price of every job and the total against the spend cap (free, spends nothing).
With --yes it runs the jobs; the cap in higgsfield.py still refuses anything that would go over.
"""
from __future__ import annotations

import json
import math
from pathlib import Path

from . import higgsfield as H
from . import job as J
from .paths import shape_of

IMAGE = "alibaba/qwen-image-3/text-to-image"
VIDEO_MODELS = {"kling": H.KLING, "seedance": H.SEEDANCE}


def video_body(kind: str, image_url: str, prompt: str, seconds: float) -> dict:
    if kind == "kling":
        return {"image_url": image_url, "prompt": prompt, "duration": max(3, min(15, math.ceil(seconds))), "sound": "off"}
    return {"image_url": image_url, "prompt": prompt, "duration": max(4, min(15, math.ceil(seconds))),
            "resolution": "720p", "generate_audio": False}


def quote(job: Path, shots: list[str] | None = None, kind: str = "kling") -> dict:
    """Free price check from Higgsfield's estimate endpoint. Already-generated frames/clips cost 0."""
    job = job.resolve()
    J.check_can_send(job, J.load(job))
    plan = json.loads((job / "plan.json").read_text(encoding="utf-8"))
    prompts = {s["id"]: s for s in json.loads((job / "gen_prompts.json").read_text(encoding="utf-8"))["shots"]}
    secs = {s["id"]: s["seconds"] for s in plan["shots"]}
    todo = [s for s in prompts if not shots or s in shots]
    model = VIDEO_MODELS[kind]
    src = json.loads((job / "out" / "ref" / "breakdown.json").read_text(encoding="utf-8")).get("source") or {}
    aspect = shape_of(src.get("width"), src.get("height"))
    (job / "frames").mkdir(exist_ok=True)
    (job / "clips").mkdir(exist_ok=True)

    rows, total = [], 0.0
    for sid in todo:
        have_frame = (job / "frames" / f"{sid}.png").is_file()
        have_clip = (job / "clips" / f"{sid}_{kind}.mp4").is_file()
        img_body = {"prompt": prompts[sid]["image_prompt"], "resolution": "1k", "aspect_ratio": aspect}
        vid_body = video_body(kind, "https://example.com/frame.png", prompts[sid]["video_prompt"], secs[sid])
        e_img = 0.0 if have_frame else H.estimate(IMAGE, img_body)
        e_vid = 0.0 if have_clip else H.estimate(model, vid_body)
        if e_img is None or e_vid is None:
            raise SystemExit(f"No price for {sid}; refusing to guess.")
        rows.append((sid, vid_body["duration"], e_img, e_vid))
        total += e_img + e_vid
    return {"rows": rows, "total": round(total, 4), "prompts": prompts, "secs": secs, "model": model, "aspect": aspect}


def run(job: Path, shots: list[str] | None, kind: str = "kling", yes: bool = False) -> int:
    job = job.resolve()
    q = quote(job, shots, kind)
    rows, total, prompts, secs, model, aspect = q["rows"], q["total"], q["prompts"], q["secs"], q["model"], q["aspect"]
    print(f"{'shot':<10}{'secs':>5}{'frame $':>9}{'clip $':>9}   ({kind})")
    for sid, d, a, b in rows:
        print(f"{sid:<10}{d:>5}{a:>9.3f}{b:>9.3f}")
    print(f"{'total':<10}{'':>5}{'':>9}{total:>9.3f}   spent so far ${H.spent():.2f} of cap ${H.cap():.2f}")
    if not yes:
        print("\nDry run only. Add --yes to spend.")
        return 0
    H.check_cap(total)

    for sid, d, _, _ in rows:
        frame = job / "frames" / f"{sid}.png"
        clip = job / "clips" / f"{sid}_{kind}.mp4"
        if not frame.is_file():
            body = {"prompt": prompts[sid]["image_prompt"], "resolution": "1k", "aspect_ratio": aspect}
            res = H.run_job(IMAGE, body, H.estimate(IMAGE, body), f"{job.name} {sid} frame", frame)
            J.mark(job, "frames", res["status"], kind="image", shot=sid, model=IMAGE, request_id=res.get("request_id"))
            if res["status"] != "completed":
                print(f"{sid}: frame {res['status']} (not charged)")
                continue
            print(f"{sid}: frame saved -> {frame}")
        if not clip.is_file():
            url = H.upload(frame)
            body = video_body(kind, url, prompts[sid]["video_prompt"], secs[sid])
            res = H.run_job(model, body, H.estimate(model, body), f"{job.name} {sid} clip {kind}", clip)
            J.mark(job, "generate", res["status"], kind="video", shot=sid, model=model, request_id=res.get("request_id"), seconds=body["duration"])
            print(f"{sid}: clip {res['status']}" + (f" -> {clip}" if res["status"] == "completed" else " (not charged)"))
    print(f"\nspent so far ${H.spent():.2f} of cap ${H.cap():.2f}")
    return 0
