"""Push an export folder to the dashboard via its sync script (direct to Neon + private Blob).

Laptop: the dashboard's .env.local holds DATABASE_URL + BLOB_READ_WRITE_TOKEN (`npm run sync`).
Modal:  those come from the environment (Modal secret) and the script runs with `npx tsx` directly.
"""
from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path

from . import export

DASHBOARD = Path(os.environ.get("REA_DASHBOARD_DIR", str(Path(__file__).resolve().parents[2] / "dashboard")))


def push(export_dir: Path) -> int:
    if (DASHBOARD / ".env.local").is_file():
        npm = shutil.which("npm") or shutil.which("npm.cmd")
        if not npm:
            raise SystemExit("npm not found on PATH")
        cmd = [npm, "run", "sync", "--", str(export_dir)]
    elif os.environ.get("DATABASE_URL") and os.environ.get("BLOB_READ_WRITE_TOKEN"):
        npx = shutil.which("npx") or shutil.which("npx.cmd")
        if not npx:
            raise SystemExit("npx not found on PATH")
        cmd = [npx, "tsx", "scripts/sync.ts", str(export_dir)]
    else:
        raise SystemExit(f"Dashboard sync not set up: no {DASHBOARD / '.env.local'} and no DATABASE_URL/BLOB_READ_WRITE_TOKEN")
    rc = subprocess.run(cmd, cwd=DASHBOARD).returncode
    if rc:
        raise SystemExit(f"dashboard sync failed (exit {rc})")
    return 0


def run(job: Path) -> int:
    job = job.resolve()
    rc = export.run(job)
    if rc:
        return rc
    return push(job / "export")
