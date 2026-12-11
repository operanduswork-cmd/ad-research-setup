"""The cloud worker for the dashboard's "Make this ad" button (Modal: https://modal.com).

  modal deploy modal_app.py                       deploy; prints the trigger URL for the dashboard (MODAL_TRIGGER_URL)
  modal run modal_app.py::run_job --job-id 7      run one job now, logs in this terminal
  modal run modal_app.py::scout --campaign campaigns/example-office-cleaning.json    scout a campaign in the cloud

Nothing runs on a timer: work starts only from a button click (trigger) or a command above.

Secret "rea-secrets" (modal secret create rea-secrets KEY=value ...):
  ANTHROPIC_API_KEY, HIGGSFIELD_API_KEY, HIGGSFIELD_SPEND_CAP, APIFY_KEY,
  DATABASE_URL, BLOB_READ_WRITE_TOKEN, MODAL_TRIGGER_TOKEN, MEDIA_URL, MEDIA_TOKEN
Volume "rea-data" at /data: job folders, campaigns, brand kits, rea's model cache, the Higgsfield spend ledger.
"""
from __future__ import annotations

import hmac
import re
import os
from pathlib import Path

import modal
from fastapi import Header, HTTPException, Request

HERE = Path(__file__).resolve().parent
DASHBOARD = Path(os.environ.get("REA_DASHBOARD_DIR", str(Path(__file__).resolve().parent.parent / "dashboard")))
JUNK = ["**/__pycache__", "**/.git", "**/.pytest_cache", "**/*.mp4", "**/*.pyc", "**/node_modules"]

image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("ffmpeg", "curl", "ca-certificates", "fonts-dejavu-core", "fonts-liberation", "libglib2.0-0", "libgomp1")
    .run_commands(
        "curl -fsSL https://deb.nodesource.com/setup_22.x | bash -",
        "apt-get install -y nodejs",
    )
    # rea-video (reverse engineering), as on the laptop: OCR + speech extras, headless OpenCV only
    .add_local_dir(HERE / "vendor" / "rea-video", "/opt/rea-video", copy=True, ignore=JUNK + ["tests", "docs"])
    .run_commands(
        "pip install '/opt/rea-video[ocr,asr]'",
        "pip uninstall -y opencv-python || true",
        "pip install --force-reinstall --no-deps 'opencv-python-headless>=4.8,<5'",
    )
    .pip_install("anthropic>=2.12", "psycopg[binary]>=3.3", "Pillow>=10", "fastapi[standard]")
    # the dashboard's own sync + blob scripts, so uploads use the same proven code as the laptop
    .run_commands(
        "mkdir -p /app/dashboard && cd /app/dashboard && npm init -y >/dev/null && "
        "npm install --no-audit --no-fund tsx@4.23.15 @vercel/blob@2.9.0 drizzle-orm@0.45.4 @neondatabase/serverless@1.2.1"
    )
    .env({
        "REMAKER_BRAIN": "api",             # Claude through the Anthropic API (no subscription in the cloud)
        "REMAKER_DATA": "/data",
        "REA_RUNS": "/data/runs",
        "REA_DASHBOARD_DIR": "/app/dashboard",
        "REA_VIDEO_MODELS": "/data/cache/rea-video/models",   # downloaded once, kept on the Volume
        "REA_VIDEO_HOME": "/data/rea-video-home",
        "PYTHONPATH": "/app",
        "PYTHONUNBUFFERED": "1",
        "PYTHONUTF8": "1",
    })
    .add_local_file(DASHBOARD / "tsconfig.json", "/app/dashboard/tsconfig.json")
    .add_local_dir(DASHBOARD / "scripts", "/app/dashboard/scripts")
    .add_local_dir(DASHBOARD / "src" / "db", "/app/dashboard/src/db")
    .add_local_file(DASHBOARD / "src" / "lib" / "media.ts", "/app/dashboard/src/lib/media.ts")
    .add_local_dir(HERE / "remaker", "/app/remaker", ignore=JUNK + ["tests"])
)

app = modal.App("rea-remaker", image=image)
data = modal.Volume.from_name("rea-data", create_if_missing=True)
secrets = [modal.Secret.from_name("rea-secrets")]


@app.function(volumes={"/data": data}, secrets=secrets, cpu=4.0, memory=8192, timeout=90 * 60, max_containers=1)
def run_job(job_id: int) -> str:
    """One "Make this ad" job. max_containers=1: one job at a time, so the spend ledger has a single writer."""
    from remaker import worker
    try:
        out = worker.run(job_id)
        print(out)
        return out
    finally:
        data.commit()


@app.function(secrets=secrets, cpu=0.25, memory=256, timeout=30)
@modal.fastapi_endpoint(method="POST")
def trigger(body: dict, authorization: str | None = Header(default=None)) -> dict:
    """Called by the dashboard's Server Actions. Checks the shared token, queues run_job and returns at once."""
    want = os.environ.get("MODAL_TRIGGER_TOKEN", "")
    got = (authorization or "").removeprefix("Bearer ").strip()
    if not want or not hmac.compare_digest(got, want):
        raise HTTPException(status_code=401, detail="bad token")
    if body.get("scout") is not None:  # "Scout a new campaign" (or Retry) from the dashboard
        slug = str(body["scout"])
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,80}", slug):
            raise HTTPException(status_code=400, detail="bad campaign slug")
        call = scout_job.spawn(slug)
        return {"ok": True, "scout": slug, "call_id": call.object_id}
    try:
        job_id = int(body.get("job_id"))
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="job_id must be a number")
    call = run_job.spawn(job_id)
    return {"ok": True, "job_id": job_id, "call_id": call.object_id}


@app.function(volumes={"/data": data}, secrets=secrets, cpu=4.0, memory=8192, timeout=120 * 60, max_containers=1)
def scout_job(slug: str) -> str:
    """A campaign the dashboard queued: claim it (queued -> running) and run the same chain as the laptop runner."""
    from remaker import jobs as JB
    from remaker import scout_runner
    with JB.connect() as db:
        row = db.execute("update campaigns set scout_status = 'running', scout_error = null, scout_step = 'starting', "
                         "updated_at = now() where slug = %s and scout_status = 'queued' returning *", (slug,)).fetchone()
    if not row:
        return f"{slug}: not queued (already running or done)"
    try:
        ok = scout_runner.process(row)
        return f"{slug}: {'done' if ok else 'failed'}"
    except KeyboardInterrupt:
        # Modal preempted the container and will restart this input: put the scout back in the queue so the restart
        # can claim it (cached Ad Library results mean nothing paid runs twice).
        with JB.connect() as db:
            db.execute("update campaigns set scout_status = 'queued', scout_error = null, "
                       "scout_step = 'restarting after a cloud interruption', updated_at = now() where slug = %s", (slug,))
        raise
    finally:
        data.commit()


@app.function(volumes={"/data": data}, secrets=secrets, cpu=4.0, memory=8192, timeout=90 * 60, max_containers=1)
def scout_remote(campaign_json: str) -> str:
    import json
    from remaker import campaign_export, discover, sync, worker
    c = json.loads(campaign_json)
    path = Path("/data/campaigns") / f"{c['slug']}.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(campaign_json, encoding="utf-8")
    try:
        worker.ensure_brand(c["brand"])
        discover.discover(path)
        discover.backfill(path)  # the relevant ads the scout didn't watch: video + strip, so every ad plays
        sync.push(campaign_export.run(path))
        return f"scouted and synced {c['slug']}"
    finally:
        data.commit()


# ---- media store: the dashboard's files (frame strips, ad videos, breakdown frames, finished videos) on the Volume ----
# Same protocol as media-worker/ (the dashboard's src/lib/media.ts): PUT/DELETE with the bearer token, GET with a signed
# short-lived link (HMAC-SHA256 of "<key>\n<exp>" keyed with MEDIA_TOKEN) or the bearer token. Range is supported so
# videos seek. Files live under /data/media/<key>.
MEDIA_ROOT = "/data/media"


@app.function(volumes={"/data": data}, secrets=secrets, cpu=0.5, memory=512, timeout=300, scaledown_window=300)
@modal.concurrent(max_inputs=64)
@modal.asgi_app()
def media():
    import hashlib
    import time as _time
    from starlette.applications import Starlette
    from starlette.responses import JSONResponse, Response, StreamingResponse
    from starlette.routing import Route
    token = os.environ.get("MEDIA_TOKEN", "")
    types = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml",
             ".webp": "image/webp", ".mp4": "video/mp4", ".json": "application/json"}

    def path_for(key: str) -> Path | None:
        if not key or ".." in key.split("/") or key.startswith("/"):
            return None
        return Path(MEDIA_ROOT) / key

    def bearer_ok(req) -> bool:
        got = (req.headers.get("authorization") or "").removeprefix("Bearer ").strip()
        return bool(token) and hmac.compare_digest(got, token)

    def signed_ok(req, key: str) -> bool:
        try:
            exp = int(req.query_params.get("exp", "0"))
        except ValueError:
            return False
        sig = req.query_params.get("sig", "")
        want = hmac.new(token.encode(), f"{key}\n{exp}".encode(), hashlib.sha256).hexdigest()
        return bool(token) and exp >= _time.time() and hmac.compare_digest(sig, want)

    async def put(req):
        key = req.path_params["key"]
        if not bearer_ok(req):
            return Response("unauthorized", status_code=401)
        p = path_for(key)
        if p is None:
            return Response("bad key", status_code=400)
        p.parent.mkdir(parents=True, exist_ok=True)
        tmp = p.with_name(p.name + ".part")
        size = 0
        with open(tmp, "wb") as f:
            async for chunk in req.stream():
                f.write(chunk)
                size += len(chunk)
        tmp.replace(p)
        data.commit()
        return JSONResponse({"ok": True, "key": key, "size": size})

    async def delete(req):
        key = req.path_params["key"]
        if not bearer_ok(req):
            return Response("unauthorized", status_code=401)
        p = path_for(key)
        if p and p.is_file():
            p.unlink()
            data.commit()
        return JSONResponse({"ok": True, "key": key})

    async def get(req):
        key = req.path_params["key"]
        if not (bearer_ok(req) or signed_ok(req, key)):
            return Response("forbidden", status_code=403)
        p = path_for(key)
        if p is None:
            return Response("bad key", status_code=400)
        if not p.is_file():
            data.reload()  # written by another container since this one started
        if not p.is_file():
            return Response("not found", status_code=404)
        size = p.stat().st_size
        headers = {"content-type": types.get(p.suffix.lower(), "application/octet-stream"), "accept-ranges": "bytes",
                   "cache-control": "private, max-age=3600"}
        start, end = 0, size - 1
        rng = req.headers.get("range", "")
        partial = False
        if rng.startswith("bytes="):
            a, _, b = rng[6:].partition("-")
            try:
                if a == "" and b:
                    start, end = max(0, size - int(b)), size - 1
                else:
                    start, end = int(a), (min(int(b), size - 1) if b else size - 1)
                partial = start <= end < size
            except ValueError:
                partial = False
            if not partial:
                return Response(status_code=416, headers={"content-range": f"bytes */{size}"})
        length = end - start + 1
        headers["content-length"] = str(length)
        if partial:
            headers["content-range"] = f"bytes {start}-{end}/{size}"
        if req.method == "HEAD":
            return Response(status_code=206 if partial else 200, headers=headers)

        def chunks():
            with open(p, "rb") as f:
                f.seek(start)
                left = length
                while left > 0:
                    buf = f.read(min(1 << 20, left))
                    if not buf:
                        break
                    left -= len(buf)
                    yield buf

        return StreamingResponse(chunks(), status_code=206 if partial else 200, headers=headers)

    async def route(req):
        return await {"PUT": put, "DELETE": delete}.get(req.method, get)(req)

    return Starlette(routes=[Route("/o/{key:path}", route, methods=["GET", "HEAD", "PUT", "DELETE"])])


@app.function(volumes={"/data": data}, secrets=secrets, cpu=4.0, memory=8192, timeout=120 * 60, max_containers=1)
def resync_all(only: str = "") -> str:
    """Re-upload every campaign and job folder on the Volume to the media store (after moving to R2). No scouting,
    no paid calls: export (small web copies) + sync only. only = a slug or job folder name to do just that one."""
    import json as _json
    from remaker import campaign_export, sync
    done, failed = [], []
    for path in sorted(Path("/data/campaigns").glob("*.json")):
        slug = path.stem
        if only and only != slug:
            continue
        if not (path.parent / slug / "ranked.json").is_file():
            continue
        try:
            sync.push(campaign_export.run(path))
            done.append(slug)
        except BaseException as e:  # keep going: one bad campaign shouldn't stop the rest
            failed.append(f"{slug}: {e}")
    for jd in sorted(Path("/data/runs").glob("*")):
        if only and only != jd.name:
            continue
        if not (jd / "job.json").is_file():
            continue
        try:
            sync.run(jd)
            done.append(jd.name)
        except BaseException as e:
            failed.append(f"{jd.name}: {e}")
    data.commit()
    return _json.dumps({"done": done, "failed": failed})


@app.local_entrypoint()
def resync(only: str = ""):
    """modal run modal_app.py::resync [--only <slug|job>]"""
    print(resync_all.remote(only))


@app.local_entrypoint()
def scout(campaign: str):
    """modal run modal_app.py::scout --campaign campaigns/<slug>.json"""
    print(scout_remote.remote(Path(campaign).read_text(encoding="utf-8")))
