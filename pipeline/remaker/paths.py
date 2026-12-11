"""Where data lives. Laptop defaults are unchanged; on Modal set REMAKER_DATA=/data (a Volume).

  REMAKER_DATA   root for campaigns/, brands/, runs/ and spend.json  (default: the project folder)
  REA_RUNS       job folders                                          (default: ~/Videos/rea-video-runs, or $REMAKER_DATA/runs)
  REA_VIDEO_EXE  rea-video executable                                 (default: on PATH)
"""
from __future__ import annotations

import os
import shutil
from pathlib import Path

PROJECT = Path(__file__).resolve().parent.parent
_DATA = os.environ.get("REMAKER_DATA")
DATA = Path(_DATA) if _DATA else PROJECT

CAMPAIGNS = DATA / "campaigns"
BRANDS = DATA / "brands" if (DATA / "brands").is_dir() or _DATA else PROJECT / "brands"
LEDGER = DATA / "spend.json"
RUNS = Path(os.environ.get("REA_RUNS") or (DATA / "runs" if _DATA else str(Path.home() / "Videos" / "rea-video-runs")))


def rea_video_exe() -> str:
    if os.environ.get("REA_VIDEO_EXE"):
        return os.environ["REA_VIDEO_EXE"]
    found = shutil.which("rea-video")
    if found:
        return found
    raise FileNotFoundError("rea-video not found: install it (see README) or set REA_VIDEO_EXE")


def shape_of(w: int | None, h: int | None) -> str:
    """'9:16', '1:1' or '16:9' for a video's width/height (unknown -> 16:9)."""
    if not w or not h:
        return "16:9"
    r = h / w
    return "9:16" if r > 1.2 else "1:1" if r > 0.85 else "16:9"


SIZES = {"9:16": (720, 1280), "1:1": (720, 720), "16:9": (1280, 720)}
