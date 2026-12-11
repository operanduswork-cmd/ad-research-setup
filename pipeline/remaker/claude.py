"""One Claude call, plus JSON-reply parsing. Two backends, same return shape:

  REMAKER_BRAIN=subscription (default)  headless Claude Code on the owner's subscription (`claude -p`), laptop only
  REMAKER_BRAIN=api                     Anthropic API (ANTHROPIC_API_KEY), for Modal / any server

Callers that need images pass `images=[paths relative to cwd]`. The subscription backend lets Claude Read them
with its tool; the API backend attaches them to the message, each labelled with its path.
"""
from __future__ import annotations

import base64
import io
import json
import os
import shutil
import subprocess
import time
from pathlib import Path

DENY = ["Bash", "Write", "Edit", "NotebookEdit", "WebFetch", "WebSearch", "Agent", "Task"]

API_MODELS = {"opus": "claude-opus-5-5", "sonnet": "claude-sonnet-5-5", "haiku": "claude-haiku-5-5"}
API_MAX_TOKENS = 64000
MAX_IMAGE_EDGE = 1568  # longer edges are downscaled by the API anyway; sending less is faster and cheaper

API_IMAGE_NOTE = """

---
(Operator note: in this run you have no tools. Every image referred to above is attached to this message,
each preceded by a line "Image: <path>". Look at them all before answering.)"""


def brain() -> str:
    return os.environ.get("REMAKER_BRAIN", "subscription").strip().lower()


def call(prompt: str, cwd: Path, model: str = "opus", effort: str = "high", tools: tuple[str, ...] = (),
         images: list[str] | None = None) -> dict:
    if brain() == "api":
        return _api_call(prompt, Path(cwd), model, effort, images or [])
    return _cli_call(prompt, Path(cwd), model, effort, tools)


# ---------- subscription: claude -p ----------

def _cli_call(prompt: str, cwd: Path, model: str, effort: str, tools: tuple[str, ...]) -> dict:
    exe = shutil.which("claude")
    if not exe:
        raise SystemExit("claude CLI not found on PATH (or set REMAKER_BRAIN=api)")
    cmd = [exe, "-p", "--output-format", "json", "--model", model, "--effort", effort,
           "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence", "--no-chrome",
           "--settings", json.dumps({"disableAllHooks": True})]
    if tools:
        cmd += ["--allowedTools", *tools]
    cmd += ["--disallowedTools", *[t for t in DENY if t not in tools]]
    env = {**os.environ, "CLAUDE_CODE_MAX_OUTPUT_TOKENS": os.environ.get("CLAUDE_CODE_MAX_OUTPUT_TOKENS", "64000")}
    env.pop("ANTHROPIC_API_KEY", None)  # always the subscription login, never a stray key
    t0 = time.time()
    p = subprocess.run(cmd, input=prompt, cwd=cwd, env=env, capture_output=True, text=True,
                       encoding="utf-8", errors="replace", timeout=1800)
    try:
        res = json.loads(p.stdout)
    except json.JSONDecodeError:
        res = {"is_error": True, "result": p.stdout[-2000:], "stderr": p.stderr[-2000:]}
    res["_seconds"] = round(time.time() - t0, 1)
    res["_exit"] = p.returncode
    res["_brain"] = "subscription"
    return res


# ---------- API: Anthropic SDK ----------

def _image_block(path: Path) -> dict:
    from PIL import Image
    im = Image.open(path)
    im.load()
    if max(im.size) > MAX_IMAGE_EDGE:
        k = MAX_IMAGE_EDGE / max(im.size)
        im = im.resize((max(1, int(im.width * k)), max(1, int(im.height * k))))
    buf = io.BytesIO()
    im.convert("RGB").save(buf, "JPEG", quality=88)
    return {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg",
                                        "data": base64.standard_b64encode(buf.getvalue()).decode("ascii")}}


def content_blocks(prompt: str, cwd: Path, images: list[str]) -> list[dict]:
    blocks: list[dict] = []
    missing = []
    for rel in images:
        p = (cwd / rel) if not Path(rel).is_absolute() else Path(rel)
        if not p.is_file():
            missing.append(rel)
            continue
        blocks.append({"type": "text", "text": f"Image: {rel}"})
        blocks.append(_image_block(p))
    if missing:
        blocks.append({"type": "text", "text": "Not available (skip): " + ", ".join(missing)})
    blocks.append({"type": "text", "text": prompt + (API_IMAGE_NOTE if images else "")})
    return blocks


def _api_call(prompt: str, cwd: Path, model: str, effort: str, images: list[str]) -> dict:
    import anthropic
    model_id = API_MODELS.get(model, model)
    client = anthropic.Anthropic(max_retries=3, timeout=1800.0)
    t0 = time.time()
    res: dict = {"_brain": "api", "model": model_id, "num_turns": 1}
    try:
        # Server-side refusal fallback (beta): on a policy decline the API re-runs on a fallback model in the same call.
        with client.beta.messages.stream(
            model=model_id,
            max_tokens=API_MAX_TOKENS,
            output_config={"effort": effort},
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
            messages=[{"role": "user", "content": content_blocks(prompt, cwd, images)}],
        ) as stream:
            msg = stream.get_final_message()
    except anthropic.BadRequestError as e:
        res.update(is_error=True, subtype="error_bad_request", result=f"400: {e.message}")
    except anthropic.AuthenticationError:
        res.update(is_error=True, subtype="error_auth", result="Anthropic API key missing or invalid (ANTHROPIC_API_KEY)")
    except anthropic.RateLimitError as e:
        res.update(is_error=True, subtype="error_rate_limit", result=f"rate limited after retries: {e.message}")
    except anthropic.APIStatusError as e:
        res.update(is_error=True, subtype=f"error_{e.status_code}", result=f"API error {e.status_code}: {e.message}")
    except anthropic.APIConnectionError as e:
        res.update(is_error=True, subtype="error_connection", result=f"network error: {e}")
    else:
        text = "".join(b.text for b in msg.content if getattr(b, "type", "") == "text")
        u = msg.usage
        # the stream's final message (ParsedBetaMessage) has no _request_id; the id lives on the stream response
        rid = getattr(msg, "_request_id", None) or getattr(getattr(stream, "response", None), "headers", {}).get("request-id")
        res.update(result=text, stop_reason=msg.stop_reason, served_by=msg.model, request_id=rid,
                   usage={"input_tokens": u.input_tokens, "output_tokens": u.output_tokens,
                          "cache_read_input_tokens": getattr(u, "cache_read_input_tokens", None)})
        try:  # one line per API call, so a run's Claude cost can be added up afterwards
            from .paths import DATA
            with open(DATA / "anthropic_usage.jsonl", "a", encoding="utf-8") as f:
                f.write(json.dumps({"t": time.strftime("%Y-%m-%d %H:%M:%S"), "model": msg.model, "cwd": str(cwd),
                                    "in": u.input_tokens, "out": u.output_tokens}) + "\n")
        except Exception:
            pass
        if msg.stop_reason == "refusal":
            det = getattr(msg, "stop_details", None)
            res.update(is_error=True, subtype="error_refusal",
                       result=f"refused ({getattr(det, 'category', None)}): {getattr(det, 'explanation', '')}")
        elif msg.stop_reason == "max_tokens":
            res.update(is_error=True, subtype="error_max_tokens")
        else:
            res.update(is_error=False, subtype="success")
    res["_seconds"] = round(time.time() - t0, 1)
    res["_exit"] = 0 if not res.get("is_error") else 1
    return res


# ---------- shared ----------

def info(res: dict) -> dict:
    keys = ("subtype", "is_error", "num_turns", "stop_reason", "_seconds", "_exit", "_brain", "usage", "served_by")
    return {k: res.get(k) for k in keys if k in res}


def failed(res: dict) -> str | None:
    if res.get("is_error") or res.get("subtype") not in (None, "success"):
        return f"claude call failed: {info(res)} {str(res.get('result'))[:500]}"
    return None


def json_reply(text: str) -> dict:
    t = (text or "").strip()
    if t.startswith("```"):
        t = t.split("\n", 1)[1] if "\n" in t else t
        t = t.rsplit("```", 1)[0]
    a, b = t.find("{"), t.rfind("}")
    if a < 0 or b < a:
        raise ValueError("no JSON object in the reply")
    return json.loads(t[a:b + 1])
