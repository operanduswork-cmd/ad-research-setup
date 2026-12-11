"""The laptop runner: Ad Wizard jobs, then campaigns the dashboard queued for scouting ("Scout a new campaign").

  python -m remaker runner [--once]          (`scout-runner` is an alias)

Jobs: every poll first runs the oldest job with status queued or approved (worker.run claims it atomically and runs
it in its mode: breakdown -> ready, or the full make). A job stopped with Ctrl-C is marked failed by the worker.

Scouts: polls the dashboard's `campaigns` table every 30 s for scout_status = 'queued', claims one atomically, writes
campaigns/<slug>.json from the row's config, then runs the same chain as modal_app.scout_remote:
brand kit -> discover -> backfill (every relevant ad gets its video) -> export -> sync. One campaign at a time.
Progress goes to scout_step and scout_log; the end state is scout_status 'done' or 'failed' (+ scout_error).
Ctrl-C stops cleanly: a campaign stopped mid-run is marked 'failed' with "interrupted" (never re-queued by itself,
so nothing paid runs again unless someone presses the button again).
"""
from __future__ import annotations

import json
import re
import time
import traceback
from pathlib import Path

from . import jobs as JB
from .paths import CAMPAIGNS

POLL_S = 30
SLUG = re.compile(r"^[a-z0-9][a-z0-9-]{0,80}$")


def claim() -> dict | None:
    """Oldest queued campaign -> 'running'. None if nothing is queued (or another runner got it first)."""
    with JB.connect() as db:
        for r in db.execute("select slug from campaigns where scout_status = 'queued' "
                            "order by updated_at nulls last, slug").fetchall():
            row = db.execute("update campaigns set scout_status = 'running', scout_error = null, scout_step = 'starting', "
                             "updated_at = now() where slug = %s and scout_status = 'queued' returning *",
                             (r["slug"],)).fetchone()
            if row:
                return row
    return None


def step(slug: str, name: str) -> None:
    print(f"[{slug}] {name}", flush=True)
    entry = json.dumps([{"t": time.strftime("%Y-%m-%d %H:%M:%S"), "step": name}])
    with JB.connect() as db:
        db.execute("update campaigns set scout_step = %s, scout_log = coalesce(scout_log, '[]'::jsonb) || %s::jsonb, "
                   "updated_at = now() where slug = %s", (name, entry, slug))


def finish(slug: str, status: str, error: str | None = None) -> None:
    with JB.connect() as db:
        db.execute("update campaigns set scout_status = %s, scout_error = %s, updated_at = now() where slug = %s",
                   (status, error, slug))


def campaign_file(row: dict) -> Path:
    """campaigns/<slug>.json from the row's config (slug, brand and country filled from the row's columns)."""
    slug = row["slug"]
    if not SLUG.match(slug or ""):
        raise SystemExit(f"bad campaign slug {slug!r}")
    c = dict(row.get("config") or {})
    c["slug"] = slug
    c["brand"] = row.get("brand_id") or c.get("brand")
    if not c.get("country") and row.get("country"):
        c["country"] = row["country"]
    for k in ("niche", "objective", "ad_wanted"):
        if not c.get(k) and row.get(k):
            c[k] = row[k]
    if not c.get("brand"):
        raise SystemExit("campaign has no brand")
    path = CAMPAIGNS / f"{slug}.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(c, indent=1, ensure_ascii=False), encoding="utf-8")
    return path


def run_one(row: dict) -> None:
    """The scout chain for one claimed row. Raises on failure."""
    from . import campaign_export, discover, sync, worker
    slug = row["slug"]
    path = campaign_file(row)
    c = json.loads(path.read_text(encoding="utf-8"))
    step(slug, "brand kit")
    worker.ensure_brand(c["brand"])
    step(slug, "scouting the Ad Library (find, judge, watch, rank)")
    if discover.discover(path):
        raise SystemExit("discover failed")
    step(slug, "getting every relevant ad (video, frames, transcript)")
    if discover.backfill(path):
        raise SystemExit("backfill failed")
    step(slug, "export")
    ex = campaign_export.run(path)
    step(slug, "sync to dashboard")
    sync.push(ex)
    step(slug, "done")


def process(row: dict) -> bool:
    slug = row["slug"]
    try:
        run_one(row)
    except KeyboardInterrupt:
        finish(slug, "failed", "interrupted (runner stopped with Ctrl-C)")
        raise
    except (Exception, SystemExit) as e:
        traceback.print_exc()
        msg = str(e) or type(e).__name__
        try:
            step(slug, "failed")
        finally:
            finish(slug, "failed", msg[:1000])
        return False
    finish(slug, "done")
    return True


def job_ids() -> list[int]:
    """Ad Wizard jobs waiting for this runner (queued breakdowns/makes, approved makes), oldest first."""
    with JB.connect() as db:
        return [r["id"] for r in db.execute("select id from jobs where status in ('queued', 'approved') "
                                            "order by id").fetchall()]


def run_job() -> bool | None:
    """Run the oldest runnable job via worker.run (it claims atomically). None if there was nothing to run."""
    from . import worker
    for job_id in job_ids():
        print(f"[job {job_id}] started", flush=True)
        out = worker.run(job_id)
        if "not runnable" in out:  # another runner (or Modal) took it between the poll and the claim
            print(f"[job {job_id}] skipped: {out}", flush=True)
            continue
        print(f"[job {job_id}] finished: {out}", flush=True)
        return ": failed" not in out
    return None


def run_scout() -> bool | None:
    """Claim and run the oldest queued scout. None if nothing is queued."""
    row = claim()
    if not row:
        return None
    print(f"[{row['slug']}] scout started", flush=True)
    ok = process(row)
    print(f"[{row['slug']}] scout {'done' if ok else 'FAILED'}", flush=True)
    return ok


def main(once: bool = False) -> int:
    """The laptop runner: each poll runs at most one queued job, then at most one queued scout. --once: one item."""
    print(f"runner: polling every {POLL_S}s for Ad Wizard jobs, then queued scouts (Ctrl-C to stop)", flush=True)
    try:
        while True:
            ran = False
            try:
                ok = run_job()
                if ok is not None:
                    ran = True
                    if once:
                        return 0 if ok else 1
                ok = run_scout()
                if ok is not None:
                    ran = True
                    if once:
                        return 0 if ok else 1
            except Exception as e:  # a poll/claim error (database down, bad row): log it and try again after the sleep
                traceback.print_exc()
                print(f"runner: poll failed ({type(e).__name__}: {e}); retrying in {POLL_S}s", flush=True)
                if once:
                    return 1
                time.sleep(POLL_S)
                continue
            if once and not ran:
                print("nothing queued")
                return 0
            if not ran:
                time.sleep(POLL_S)
    except KeyboardInterrupt:
        print("\nrunner stopped")
        return 130
