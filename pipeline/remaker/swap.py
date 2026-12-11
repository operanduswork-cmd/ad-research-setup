"""Step 6: per-shot image + video prompts for the owner's brand (free, `claude -p`).

Start frames are generated fresh from these prompts, not edited from the source ad, so nothing of the source's
people, brand or captions carries over. Text and logos are added later by assemble.py, never by the image model.
"""
from __future__ import annotations

import json
from pathlib import Path

from . import claude as C
from . import job as J
from .plan import FILM_LABELS

PROMPT = """Write generation prompts for an ad's shots, for this brand.

Brand: {brand}
Look: colours {colours}; tone {tone}; do: {do}; don't: {dont}

For each shot below return:
- "image_prompt": the FIRST FRAME as a photographic still in English: shot size, camera angle, subject and their position, setting, lighting, colour mood using the brand colours naturally (clothing, props, surfaces). Specific and executable. NO text, logos, signs with words, or watermarks in the frame. People are generic and fictional.
- "video_prompt": what happens over the clip in English: the action, then the camera move. Small, natural motion. Say what you want, never what you don't want.

Shots (id, seconds, what to film, camera, light):
{shots}

Reply with ONLY JSON: {{"shots": [{{"id": "shot_002", "image_prompt": "...", "video_prompt": "..."}}]}}"""


def generated_shots(plan: dict) -> list[dict]:
    return [s for s in plan["shots"] if s.get("label") in FILM_LABELS]


def run(job: Path, model: str = "opus", effort: str = "medium") -> int:
    job = job.resolve()
    data = J.load(job)
    J.check_can_send(job, data)
    plan = json.loads((job / "plan.json").read_text(encoding="utf-8"))
    brief = json.loads((job / "brief.json").read_text(encoding="utf-8"))
    shots = generated_shots(plan)
    prompt = PROMPT.format(
        brand=f"{brief['business_name']} ({brief.get('service', '')}), {brief.get('country', 'UK')}",
        colours=", ".join(brief.get("colours") or []) or "natural", tone=brief.get("tone", ""),
        do="; ".join(brief.get("do") or []), dont="; ".join(brief.get("dont") or []),
        shots="\n".join(json.dumps({k: s.get(k) for k in ("id", "seconds", "what", "camera", "light")}, ensure_ascii=False) for s in shots))
    res = C.call(prompt, job, model, effort)
    err = C.failed(res)
    if not err:
        try:
            out = C.json_reply(res.get("result", ""))
        except (ValueError, json.JSONDecodeError) as e:
            err = f"couldn't parse the reply: {e}"
    J.mark(job, "prompts", "failed" if err else "done", kind="prompts", model=model, error=err, **C.info(res))
    if err:
        raise SystemExit(err)
    (job / "gen_prompts.json").write_text(json.dumps(out, indent=1, ensure_ascii=False), encoding="utf-8")
    for s in out["shots"]:
        print(f"\n{s['id']}\n  image: {s['image_prompt']}\n  video: {s['video_prompt']}")
    return 0
