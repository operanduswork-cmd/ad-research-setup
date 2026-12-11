"""Run one Ad Wizard job from the dashboard. Called by Modal (modal_app.run_job) or on the laptop
(`python -m remaker job <id>`, or the polling `python -m remaker runner`).

The job row's mode decides how far it goes:
  breakdown  "Move to Ad Wizard" (free): Stage A's draft_one (rea breakdown -> Claude review -> brief -> rewrite +
             plan) -> sync (source_ads, shots and generations rows) -> status ready. No shot prompts, price or gate.
  make       "Make the video" (and every row from before the wizard): the full flow below. Whatever a breakdown
             already made is skipped, so a job that was broken down first carries on cheaply.

  Stage A (free):  rea breakdown -> Claude review -> brief -> rewrite + plan -> shot prompts -> captions -> price
  Gate:            price <= the campaign's auto-approve limit (and the Higgsfield cap)  -> carry on
                   otherwise -> status needs_approval; the dashboard's "Approve $X" re-queues it as approved
  Stage B (paid):  Higgsfield frames + clips -> assemble -> sync -> done

Every step is resumable: finished artefacts in the job folder are skipped, so Retry and Approve re-run cheaply.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import traceback
from pathlib import Path

from . import jobs as JB
from .paths import BRANDS


def ensure_brand(slug: str) -> None:
    """In the cloud (REMAKER_DATA set), write brands/<slug>/ from the dashboard's brands row, so kit edits made in
    the dashboard are what the remake uses. On the laptop the local kit is the owner's source file: never touched."""
    kit_p = BRANDS / slug / "brand.json"
    if kit_p.is_file() and not os.environ.get("REMAKER_DATA"):
        return
    with JB.connect() as db:
        row = db.execute("select kit, logo, updated_at from brands where id = %s", (slug,)).fetchone()
    if not row or not row.get("kit") or "identity" not in row["kit"]:
        if kit_p.is_file():
            return
        raise SystemExit(f"brand kit '{slug}' not found in the dashboard or on disk")
    kit = dict(row["kit"])
    kit_p.parent.mkdir(parents=True, exist_ok=True)
    kit_p.write_text(json.dumps(kit, indent=1, ensure_ascii=False), encoding="utf-8")
    rel = (kit.get("look") or {}).get("logo")
    if row.get("logo") and rel and not (kit_p.parent / rel).is_file():
        fetch_blob(row["logo"], kit_p.parent / rel)


def fetch_blob(key: str, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    npx = shutil.which("npx") or shutil.which("npx.cmd")
    if not npx:
        raise SystemExit("npx not found (needed to read the private Blob store)")
    p = subprocess.run([npx, "tsx", "scripts/fetch-blob.ts", key, str(dest)], cwd=JB.DASHBOARD,
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    if p.returncode:
        raise SystemExit(f"couldn't fetch {key} from Blob: {p.stderr[-400:]}")


def run(job_id: int) -> str:
    from . import captions as CAP
    from . import discover as D
    from . import generate as G
    from . import higgsfield as H
    from . import swap as SW
    from . import sync as SY
    from . import assemble as A
    from . import env
    env.load()

    row = JB.claim(job_id)
    if not row:
        cur = JB.get(job_id)
        return f"job {job_id} not runnable (status {cur and cur['status']})"
    approved = row.get("was") == "approved"
    mode = row.get("mode") or "make"  # rows from before the Ad Wizard have no mode: they were full makes
    try:
        if mode not in ("breakdown", "make"):  # money guard: an unknown mode must never fall through to the paid flow
            raise SystemExit(f"unknown job mode {mode!r}")
        camp = JB.campaign(row["campaign"])
        ad_row = JB.scout_ad(row["campaign"], row["ad_id"])
        if not camp or not ad_row:
            raise SystemExit("campaign or scouted ad missing from the dashboard (run sync-campaign)")
        c = dict(camp["config"])
        a = dict(ad_row["data"])
        ensure_brand(c["brand"])
        jd = D.job_dir(c, a)
        JB.update(job_id, generation_id=jd.name)
        # Meta's video links expire within days: use the copy the campaign sync put in Blob
        cached = D.folder(c) / "videos" / f"{a['ad_id']}.mp4"
        if not cached.is_file() and not (jd / "out" / "ref" / "breakdown.json").is_file() and ad_row.get("video"):
            JB.step(job_id, "fetching the ad video")
            fetch_blob(ad_row["video"], cached)

        # ---- Stage A: free ----
        D.draft_one(c, a, on_step=lambda name: JB.step(job_id, name))
        if mode == "breakdown":  # "Move to Ad Wizard": free breakdown only; "Make the video" re-queues as mode make
            JB.step(job_id, "syncing the breakdown to the dashboard")
            SY.run(jd)
            JB.update(job_id, status="ready", step="breakdown ready", error=None)
            return f"job {job_id}: breakdown ready -> {jd.name}"
        if not (jd / "gen_prompts.json").is_file():
            JB.step(job_id, "shot prompts")
            if SW.run(jd):
                raise SystemExit("shot prompts failed")
        if not (jd / "captions.json").is_file():
            JB.step(job_id, "captions + post description")
            if CAP.run(jd):
                raise SystemExit("captions failed")
        JB.step(job_id, "pricing the AI shots")
        price = G.quote(jd)["total"]
        JB.update(job_id, price_usd=price)
        JB.step(job_id, "syncing the plan to the dashboard")
        SY.run(jd)

        # ---- Gate ----
        decision, why = JB.gate(price, float(camp.get("auto_approve_usd") or 0), H.cap() - H.spent(), approved)
        if decision == "approve":
            JB.update(job_id, status="needs_approval", step=why)
            return f"job {job_id}: needs approval ({why})"
        if decision == "stop":
            raise SystemExit(why)

        # ---- Stage B: paid ----
        if price > 0:
            JB.step(job_id, f"generating AI shots (${price:.2f})")
            if G.run(jd, None, "kling", yes=True):
                raise SystemExit("generation failed")
        JB.step(job_id, "building the video")
        A.run(jd)
        JB.step(job_id, "syncing the video to the dashboard")
        SY.run(jd)
        final = (jd / "final.mp4").is_file()
        JB.update(job_id, status="done" if final else "failed",
                  step="done" if final else "some clips failed; Retry generates only the missing ones",
                  error=None if final else "draft only: missing clips")
        return f"job {job_id}: {'done' if final else 'partial'} -> {jd.name}"
    except BaseException as e:  # SystemExit included: every failure lands on the card
        msg = str(e) if isinstance(e, SystemExit) else f"{type(e).__name__}: {e}\n{traceback.format_exc()[-800:]}"
        JB.update(job_id, status="failed", error=msg[:1500])
        if not isinstance(e, (SystemExit, Exception)):
            raise
        return f"job {job_id}: failed ({msg[:200]})"
