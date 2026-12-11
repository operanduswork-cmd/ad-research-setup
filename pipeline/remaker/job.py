"""Job folder helpers: job.json, the privacy guard, and running the rea-video CLI."""
from __future__ import annotations

import json
import os
import subprocess
import time
from pathlib import Path

from .paths import rea_video_exe

RV_EXE = Path(rea_video_exe())
PRIVATE_MARKERS = ("inputs/library", "inputs\\library")


def load(job: Path) -> dict:
    p = job / "job.json"
    if not p.is_file():
        raise SystemExit(f"{p} missing. Create it with at least: video, source (URL, or 'owner'), private (true/false)")
    return json.loads(p.read_text(encoding="utf-8"))


def save(job: Path, data: dict) -> None:
    (job / "job.json").write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")


def mark(job: Path, step: str, status: str, **extra) -> dict:
    data = load(job)
    data.setdefault("steps", {})[step] = status
    if extra:
        data.setdefault("calls", []).append({"step": step, "time": time.strftime("%Y-%m-%d %H:%M:%S"), **extra})
    save(job, data)
    return data


def check_can_send(job: Path, data: dict, video_in_tasks: str = "") -> None:
    """Refuse to send frames to an outside model unless the source is a public ad or the owner said OK.

    Checks the source recorded in job.json, not just the current path: a private clip copied into a
    job folder would otherwise slip past a path-only check.
    """
    paths = [str(data.get("video", "")), str(data.get("source", "")), video_in_tasks, str(job)]
    if data.get("private") is True or any(m in p for p in paths for m in PRIVATE_MARKERS):
        raise SystemExit("BLOCKED: this job is private footage (runs a/b, inputs/library). Frames never go to an outside model.")
    src = str(data.get("source", ""))
    if not src.startswith(("http://", "https://")) and data.get("owner_ok") is not True:
        raise SystemExit("BLOCKED: source isn't a public URL. Owner material needs \"owner_ok\": true in job.json (their OK first).")


def rv(*args: str, cwd: Path | None = None) -> subprocess.CompletedProcess:
    env = {**os.environ, "PYTHONUTF8": "1", "PYTHONIOENCODING": "utf-8"}
    return subprocess.run([str(RV_EXE), *args], cwd=cwd, env=env, capture_output=True, text=True,
                          encoding="utf-8", errors="replace")
