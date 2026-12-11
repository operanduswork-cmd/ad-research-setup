"""Step 3: Claude looks at the frames and fills review_answers.json, then rea-video apply-review merges it.

Runs on the owner's Claude subscription through Claude Code headless mode (`claude -p`), not an API key.
One call per video; Claude may only use the Read tool (to look at the images).
"""
from __future__ import annotations

import json
import time
from pathlib import Path

from . import claude as C
from . import job as J

ADDENDUM = """

---
(Operator note for this automated run. The rules above still apply; only the delivery changes.)
- You cannot run commands or write files in this run, so zoom_cmd and apply-review are not available. Look at the images with the Read tool instead. All paths are relative to the current directory.
- Read EVERY image in the list below before answering. Judge from what you see.
- Reply with ONLY the filled review_answers.json object: valid JSON, no markdown fences, no commentary before or after.
- Keep the template's structure and every shot id. Set "by" to "claude". All free text in English.
- Template shots over footage: when a designed layer (full-frame colour tint, big headline typography, logo or press cards, wipes) defines most of the shot and the footage underneath is a backdrop, the shot is a template shot: give code_render the highest probability and list the footage in embedded_assets (kind real_footage). Keep live_action for shots where the footage itself is the picture and any text just sits on top.
- How your answer is merged: with one reviewer, rea-video drops your label for a shot unless it is one of the tool's two best guesses (tool.label, tool.second) or in the same family (3D vs code render), or you are clearly right on frame-rate grounds. Put your true reading first; for a genuinely mixed shot, make sure the layer a remake would have to rebuild comes first.

Images to read:
{images}

review_tasks.json (tool evidence, what is said in each shot, packaging cues), without its instructions field:
{tasks}

review_answers.json template to fill:
{template}
"""


def image_list(tasks: dict, out: Path) -> list[str]:
    imgs = [tasks.get("storyboard") or "storyboard.jpg"]
    for s in tasks["shots"]:
        imgs += [v for v in (s.get("images") or {}).values() if isinstance(v, str)]
        if s.get("priority") == "high":
            imgs += [f"shots/{s['id']}_first.jpg", f"shots/{s['id']}_last.jpg"]
    for st in (tasks.get("packaging") or {}).get("stickers", []) or []:
        if st.get("image"):
            imgs.append(st["image"])
    seen, keep = set(), []
    for i in imgs:
        if i not in seen and (out / i).is_file():
            seen.add(i)
            keep.append(i)
    return keep


def build_prompt(tasks: dict, template: str, out: Path) -> tuple[str, list[str]]:
    imgs = image_list(tasks, out)
    rest = {k: v for k, v in tasks.items() if k != "instructions"}
    prompt = tasks["instructions"] + ADDENDUM.format(
        images="\n".join(f"- {i}" for i in imgs),
        tasks=json.dumps(rest, ensure_ascii=False, indent=1),
        template=template,
    )
    return prompt, imgs


def parse_answers(text: str, template: dict) -> dict:
    ans = C.json_reply(text)
    if not isinstance(ans.get("shots"), list):
        raise ValueError("reply has no shots list")
    want = {s["id"] for s in template["shots"]}
    got = {s.get("id") for s in ans["shots"]}
    if want - got:
        raise ValueError(f"reply is missing shots {sorted(want - got)}")
    if not any(s.get("label_probs") for s in ans["shots"]):
        raise ValueError("no shot has label_probs filled")
    ans["by"] = "claude"
    return ans


def top(probs: dict) -> str:
    return max(probs, key=probs.get) if probs else "-"


def run(job: Path, model: str = "opus", effort: str = "high", retries: int = 1) -> int:
    job = job.resolve()
    data = J.load(job)
    out = job / "out" / "ref"
    if not (out / "breakdown.json").is_file():
        raise SystemExit(f"{out / 'breakdown.json'} missing: run decompose first")

    r = J.rv("review", str(out), "--force")
    if r.returncode:
        raise SystemExit("rea-video review failed:\n" + r.stdout + r.stderr)
    tasks = json.loads((out / "review_tasks.json").read_text(encoding="utf-8"))
    J.check_can_send(job, data, tasks.get("video", ""))

    template_text = (out / "review_answers.json").read_text(encoding="utf-8")
    template = json.loads(template_text)
    prompt, imgs = build_prompt(tasks, template_text, out)
    rdir = job / "review"
    rdir.mkdir(exist_ok=True)
    (rdir / "prompt.txt").write_text(prompt, encoding="utf-8")
    before = {s["id"]: s["tool"]["label"] for s in tasks["shots"]}
    print(f"Sending {len(imgs)} images + instructions to Claude ({model}, effort {effort}) via your subscription...")

    ans, err = None, None
    for attempt in range(1, retries + 2):
        res = C.call(prompt, out, model, effort, tools=("Read",), images=imgs)
        stamp = time.strftime("%Y%m%d-%H%M%S")
        (rdir / f"claude_raw_{stamp}.json").write_text(json.dumps(res, indent=1, ensure_ascii=False), encoding="utf-8")
        info = C.info(res)
        err = C.failed(res)
        if not err:
            try:
                ans = parse_answers(res.get("result", ""), template)
                err = None
            except (ValueError, json.JSONDecodeError) as e:
                err = f"couldn't parse the reply: {e}"
        J.mark(job, "review", "done" if ans else "failed", kind="review", model=model, effort=effort,
               attempt=attempt, images=len(imgs), error=err, **info)
        if ans:
            break
        print(f"Attempt {attempt}: {err}")
    if not ans:
        return 1

    (rdir / "answers_claude.json").write_text(json.dumps(ans, indent=1, ensure_ascii=False), encoding="utf-8")
    (out / "review_answers.json").write_text(json.dumps(ans, indent=1, ensure_ascii=False), encoding="utf-8")
    r = J.rv("apply-review", str(out), "--by", "claude")
    (rdir / "apply_review.log").write_text(r.stdout + r.stderr, encoding="utf-8")
    print(r.stdout.strip())
    if r.returncode:
        J.mark(job, "apply-review", "failed")
        print(r.stderr[-1500:])
        return 1
    J.mark(job, "apply-review", "done")

    b = json.loads((out / "breakdown.json").read_text(encoding="utf-8"))
    raw = {s["id"]: top(s.get("label_probs") or {}) for s in ans["shots"]}
    rows = [{"id": s["id"], "tool": before.get(s["id"]), "claude_raw": raw.get(s["id"]), "merged": s["base"]["label"]}
            for s in b["shots"]]
    (rdir / "labels.json").write_text(json.dumps(rows, indent=1), encoding="utf-8")
    print("\nshot      tool          claude saw    merged")
    for x in rows:
        print(f"{x['id']:<9} {x['tool']:<13} {x['claude_raw']:<13} {x['merged']}")
    return 0
