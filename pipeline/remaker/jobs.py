"""Job rows in the dashboard's Neon database, and the auto-approve gate.

The dashboard's "Make this ad" button inserts a row in `jobs`; the worker (Modal, or this laptop) runs it and writes
progress back here. DATABASE_URL comes from the environment (Modal secret) or the dashboard's .env.local (laptop).
"""
from __future__ import annotations

import json
import os
import time
from pathlib import Path

DASHBOARD = Path(os.environ.get("REA_DASHBOARD_DIR", str(Path(__file__).resolve().parents[2] / "dashboard")))


def database_url() -> str:
    url = os.environ.get("DATABASE_URL")
    if url:
        return url
    env_local = DASHBOARD / ".env.local"
    if env_local.is_file():
        for line in env_local.read_text(encoding="utf-8").splitlines():
            if line.startswith("DATABASE_URL="):
                return line.split("=", 1)[1].strip().strip('"').strip("'")
    raise SystemExit("DATABASE_URL not set (Modal secret) and not in the dashboard's .env.local")


def connect():
    import psycopg
    from psycopg.rows import dict_row
    return psycopg.connect(database_url(), autocommit=True, row_factory=dict_row)


def get(job_id: int) -> dict | None:
    with connect() as db:
        return db.execute("select * from jobs where id = %s", (job_id,)).fetchone()


def claim(job_id: int) -> dict | None:
    """Atomically move a queued/approved job to running. None if someone else has it or it isn't runnable."""
    with connect() as db:
        return db.execute(
            "with prev as (select status from jobs where id = %s for update) "
            "update jobs set status = 'running', error = null, updated_at = now() "
            "where id = %s and status in ('queued', 'approved') "
            "returning *, (select status from prev) as was",  # was = 'queued' or 'approved'
            (job_id, job_id)).fetchone()


def update(job_id: int, **fields) -> None:
    if not fields:
        return
    cols = ", ".join(f"{k} = %s" for k in fields)
    with connect() as db:
        db.execute(f"update jobs set {cols}, updated_at = now() where id = %s", (*fields.values(), job_id))


def step(job_id: int, name: str) -> None:
    """Show the current step on the card and append it to the job's log."""
    entry = json.dumps([{"t": time.strftime("%Y-%m-%d %H:%M:%S"), "step": name}])
    with connect() as db:
        db.execute("update jobs set step = %s, log = coalesce(log, '[]'::jsonb) || %s::jsonb, updated_at = now() "
                   "where id = %s", (name, entry, job_id))


def campaign(slug: str) -> dict | None:
    with connect() as db:
        return db.execute("select * from campaigns where slug = %s", (slug,)).fetchone()


def scout_ad(slug: str, ad_id: str) -> dict | None:
    with connect() as db:
        return db.execute("select * from scout_ads where campaign = %s and ad_id = %s", (slug, ad_id)).fetchone()


def gate(price: float, limit: float, cap_left: float, approved: bool) -> tuple[str, str]:
    """('go' | 'approve' | 'stop', reason). The Higgsfield spend cap always wins, even over an approval."""
    if price > cap_left + 1e-9:
        return "stop", f"price ${price:.2f} is over what's left of the Higgsfield spend cap (${cap_left:.2f})"
    if approved:
        return "go", f"approved at ${price:.2f}"
    if price <= limit + 1e-9:
        return "go", f"${price:.2f} is within the auto-approve limit (${limit:.2f})"
    return "approve", f"${price:.2f} is over the auto-approve limit (${limit:.2f})"
