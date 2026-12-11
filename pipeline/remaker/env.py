"""Load <project>/.env into os.environ (values already set in the real environment win). No dependencies."""
from __future__ import annotations

import os
from pathlib import Path

ENV_FILE = Path(__file__).resolve().parent.parent / ".env"


def load() -> None:
    if not ENV_FILE.is_file():
        return
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k, v = k.strip(), v.strip().strip('"').strip("'")
        if k and v and k not in os.environ:
            os.environ[k] = v


def need(*names: str) -> dict[str, str]:
    """Return the named keys, or exit with a plain message saying which one is missing."""
    load()
    missing = [n for n in names if not os.environ.get(n)]
    if missing:
        raise SystemExit(f"Missing {', '.join(missing)}. Paste it into {ENV_FILE}")
    return {n: os.environ[n] for n in names}
