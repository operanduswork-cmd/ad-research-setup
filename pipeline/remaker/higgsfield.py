"""Higgsfield API client: upload, price estimate, submit, poll, download, and a hard spend cap.

Auth: HIGGSFIELD_API_KEY in <project>/.env, one `id:secret` value -> `Authorization: Key <value>`.
Spend: every submit is checked against HIGGSFIELD_SPEND_CAP (dollars, from .env) using the job's estimate and logged in
<project>/spend.json. A call that would push the total past the cap is refused before any request is made.
"""
from __future__ import annotations

import json
import mimetypes
import os
import re
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

from . import env

BASE = "https://api.higgsfield.ai"
from .paths import LEDGER
TERMINAL = {"completed", "failed", "nsfw", "canceled"}

KLING = "kling-video/v3.0/std/image-to-video"
SEEDANCE = "bytedance/seedance-2.0/image-to-video"


class HFError(RuntimeError):
    pass


def _key() -> str:
    return env.need("HIGGSFIELD_API_KEY")["HIGGSFIELD_API_KEY"]


def cap() -> float:
    env.load()
    try:
        return float(os.environ.get("HIGGSFIELD_SPEND_CAP", "0"))
    except ValueError:
        return 0.0


def _call(method: str, url: str, body: dict | None = None, headers: dict | None = None, auth: bool = True, raw: bytes | None = None):
    h = {"User-Agent": "remaker/0.1"}
    if auth:
        h["Authorization"] = f"Key {_key()}"
    if body is not None:
        h["Content-Type"] = "application/json"
    h.update(headers or {})
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    req = urllib.request.Request(url, data=data, headers=h, method=method)
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            txt = r.read().decode("utf-8", "replace")
            return r.status, (json.loads(txt) if txt.strip().startswith(("{", "[")) else txt)
    except urllib.error.HTTPError as e:
        txt = e.read().decode("utf-8", "replace")
        try:
            return e.code, json.loads(txt)
        except json.JSONDecodeError:
            return e.code, txt


def api(method: str, path: str, body: dict | None = None, headers: dict | None = None):
    return _call(method, f"{BASE}/{path.lstrip('/')}", body, headers)


# ---- ledger ---------------------------------------------------------------------------------------------------------

def ledger() -> dict:
    if LEDGER.is_file():
        return json.loads(LEDGER.read_text(encoding="utf-8"))
    return {"entries": []}


def spent() -> float:
    return round(sum(e.get("usd", 0.0) for e in ledger()["entries"] if e.get("status") != "refunded"), 4)


def _log(entry: dict) -> None:
    led = ledger()
    led["entries"].append({"time": time.strftime("%Y-%m-%d %H:%M:%S"), **entry})
    LEDGER.write_text(json.dumps(led, indent=1), encoding="utf-8")


def check_cap(usd: float) -> None:
    c = cap()
    if c <= 0:
        raise HFError("HIGGSFIELD_SPEND_CAP isn't set in .env (e.g. HIGGSFIELD_SPEND_CAP=5). Refusing to spend.")
    if spent() + usd > c + 1e-9:
        raise HFError(f"Over the cap: ${spent():.2f} already used + ${usd:.2f} for this job > ${c:.2f}. Refusing.")


# ---- calls ----------------------------------------------------------------------------------------------------------

def estimate(model: str, body: dict) -> float | None:
    """Price in USD from POST /estimate/<model>, or None if the endpoint doesn't answer for this model. Free."""
    code, res = api("POST", f"estimate/{model}", body)
    if code != 200 or not isinstance(res, dict):
        return None
    if "usd" in res:
        return float(res["usd"])
    # video models answer with a rate card: "720p: $0.0714" ... x output seconds
    desc = res.get("pricing_description") or ""
    rates = {m.group(1): float(m.group(2)) for m in re.finditer(r"(\d+p|4K):\s*\$(\d+(?:\.\d+)?)", desc)}
    if rates:
        res_key = str(body.get("resolution", "720p")).lower().replace("4k", "4K")
        rate = rates.get(res_key) or rates.get("720p") or next(iter(rates.values()))
        return round(rate * float(body.get("duration", 5)), 4)
    m = re.search(r"\$(\d+(?:\.\d+)?)\s*(?:per|/)\s*(?:image|generation|request)", desc)
    return float(m.group(1)) if m else None


def upload(path: Path) -> str:
    """Upload a local image and return its public URL (for image_url / last_image_url)."""
    ctype = mimetypes.guess_type(str(path))[0] or "image/jpeg"
    code, res = api("POST", "files/generate-upload-url", {"content_type": ctype})
    if code != 200 or not isinstance(res, dict) or "upload_url" not in res:
        raise HFError(f"upload url failed: {code} {res}")
    hdrs = dict(res.get("upload_headers") or {})
    c2, r2 = _call("PUT", res["upload_url"], headers=hdrs, auth=False, raw=Path(path).read_bytes())
    if c2 not in (200, 201, 204):
        raise HFError(f"upload failed: {c2} {r2}")
    return res["public_url"]


def submit(model: str, body: dict, est_usd: float, label: str) -> dict:
    """Cap-check, submit, return the accepted response. est_usd is what the job is expected to cost."""
    check_cap(est_usd)
    code, res = api("POST", model, body, {"Idempotency-Key": str(uuid.uuid4())})
    if code not in (200, 201, 202) or not isinstance(res, dict) or "request_id" not in res:
        raise HFError(f"submit failed: {code} {res}")
    _log({"label": label, "model": model, "request_id": res["request_id"], "usd": est_usd, "status": "submitted"})
    return res


def wait(status_url: str, every: float = 6.0, timeout: float = 1500) -> dict:
    t0 = time.time()
    while True:
        code, res = _call("GET", status_url)
        if code == 200 and isinstance(res, dict) and res.get("status") in TERMINAL:
            return res
        if time.time() - t0 > timeout:
            raise HFError(f"timed out waiting for {status_url}")
        time.sleep(every)


def settle(request_id: str, status: str) -> None:
    """failed / nsfw / canceled jobs aren't charged: mark them refunded in the ledger."""
    led = ledger()
    for e in led["entries"]:
        if e.get("request_id") == request_id:
            e["status"] = "refunded" if status in ("failed", "nsfw", "canceled") else "charged"
    LEDGER.write_text(json.dumps(led, indent=1), encoding="utf-8")


def download(url: str, dest: Path) -> Path:
    dest.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, headers={"User-Agent": "remaker/0.1"})
    with urllib.request.urlopen(req, timeout=300) as r, open(dest, "wb") as f:
        while chunk := r.read(1 << 20):
            f.write(chunk)
    return dest


def run_job(model: str, body: dict, est_usd: float, label: str, dest: Path) -> dict:
    """Submit, wait, download the result into dest. Returns the final status response."""
    acc = submit(model, body, est_usd, label)
    res = wait(acc["status_url"])
    settle(acc["request_id"], res["status"])
    if res["status"] == "completed":
        url = (res.get("video") or {}).get("url") or ((res.get("images") or [{}])[0]).get("url")
        if not url:
            raise HFError(f"completed but no output url: {res}")
        download(url, dest)
    return res
