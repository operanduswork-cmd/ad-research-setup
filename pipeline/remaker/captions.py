"""Step 9a: on-screen cards/captions per shot + the post description (free, `claude -p`), rule-checked.

Same rules as the script rewrite: only facts in the brand kit may be claimed, nothing copied from the source ad,
UK/US spelling, no source brand or tagline, the kit's avoid-words. One fix round, then anything left is flagged.
"""
from __future__ import annotations

import json
import re
import time
from pathlib import Path

from . import claude as C
from . import job as J
from . import rewrite as RW
from .plan import FILM_LABELS

PROMPT = """Design the on-screen text and the post description for an ad made for this brand. Structure comes from a reference ad; every word is new.

Brand brief:
{brief}

FACTS you may claim (cite by index in "claim"; anything else that sounds like a claim must not appear):
{facts}

New script (voice-over lines, already approved; the on-screen text should support them, not repeat them word for word):
{script}

Shots (id, start second, length in seconds, kind). "card" shots are rebuilt as designed brand cards (full-frame, brand colours, optional logo). "film" shots are clips with ONE short caption laid over them.
{shots}

Rules:
- {country} English: {spelling}. Short, punchy, plain.
- Card headline max 7 words; sub-line max 9 words; film caption max 6 words.
- Never use the source brand or tagline: {banned}. No run of 5+ words from the source script: {source}
- Don't use these words: {avoid}.
- Card timing: "t0"/"t1" are seconds RELATIVE to the start of the shot; cards in one shot must tile the shot without gaps.
- Use the logo ("logo": true) on the brand-name card and the end card. The end card carries the website and the call to action.
- The description is 2 or 3 sentences of post copy for social media, plus the website; claims only from the FACTS.

Reply with ONLY JSON:
{{"shots": [{{"id": "shot_001", "cards": [{{"t0": 0, "t1": 4.7, "headline": "...", "sub": "", "logo": false, "claim": null}}]}},
          {{"id": "shot_002", "caption": "...", "claim": 0}}],
 "description": "...", "description_claim": [0]}}"""


def _vio(out: dict, brief: dict, banned: list[str], source: str) -> list[str]:
    """Reuse the script rules on every piece of text (cards, captions, description)."""
    items: list[tuple[str, str, object]] = []
    for s in out.get("shots", []):
        for i, c in enumerate(s.get("cards") or []):
            items.append((f"{s['id']} card {i} headline", c.get("headline", ""), c.get("claim")))
            if c.get("sub"):
                items.append((f"{s['id']} card {i} sub", c["sub"], c.get("claim")))
        if s.get("caption"):
            items.append((f"{s['id']} caption", s["caption"], s.get("claim")))
    lines = [{"i": i, "start": 0, "end": 1, "text": "x", "max_words": 40} for i in range(len(items))]
    draft = {"lines": [{"text": t, "claim": c} for _, t, c in items], "cues": []}
    v = RW.rules(draft, lines, [], brief, banned, source)
    where = [w for w, _, _ in items]
    out_v = []
    for x in v:
        m = re.match(r"line (\d+): (.*)", x)
        out_v.append(f"{where[int(m.group(1))]}: {m.group(2)}" if m else x)
    for s in out.get("shots", []):
        for i, c in enumerate(s.get("cards") or []):
            if "t0" not in c or "t1" not in c:
                out_v.append(f"{s['id']} card {i}: needs t0 and t1")
    desc = out.get("description", "")
    if not desc.strip():
        out_v.append("description: empty")
    else:
        dv = RW.rules({"lines": [{"text": desc, "claim": (out.get("description_claim") or [None])[0]}], "cues": []},
                      [{"i": 0, "start": 0, "end": 1, "text": "x", "max_words": 120}], [], brief, banned, source)
        out_v += [x.replace("line 0", "description") for x in dv if "claim" not in x or "cites no fact" not in x]
    return out_v


def run(job: Path, model: str = "opus", effort: str = "medium") -> int:
    job = job.resolve()
    data = J.load(job)
    J.check_can_send(job, data)
    plan = json.loads((job / "plan.json").read_text(encoding="utf-8"))
    rw = json.loads((job / "rewrite.json").read_text(encoding="utf-8"))
    brief = rw["brief"]
    facts = RW.facts_of(brief)
    banned = [x for x in (data.get("brand"), data.get("tagline")) if x]
    source = " ".join(l["source"] for l in rw["lines"]) + " " + " ".join(c["source"] for c in rw["cues"])
    uk = brief.get("country", "UK").upper() == "UK"
    shots = [{"id": s["id"], "start": s["start"], "seconds": s["seconds"],
              "kind": "film" if s["label"] in FILM_LABELS else "card",
              "story_role": s.get("role")} for s in plan["shots"]]
    prompt = PROMPT.format(
        brief=json.dumps({k: v for k, v in brief.items() if k not in ("photos", "logo_path", "people")}, indent=1, ensure_ascii=False),
        facts="\n".join(f"{i}: {f}" for i, f in enumerate(facts)),
        script="\n".join(f"{l['start']:.1f}s: {l['text']}" for l in rw["lines"]),
        shots="\n".join(json.dumps(s, ensure_ascii=False) for s in shots),
        country="UK" if uk else "US", spelling="British, £" if uk else "American, $",
        banned=", ".join(f'"{b}"' for b in banned) or "(none)", source=json.dumps(source[:600], ensure_ascii=False),
        avoid=", ".join(brief.get("avoid_words") or []) or "(none)")

    out, hist = None, []
    for rnd in (1, 2):
        p = prompt if rnd == 1 else (
            "Your JSON broke these rules (checked by code):\n" + "\n".join(f"- {x}" for x in hist[-1]) +
            "\n\nPrevious JSON:\n" + json.dumps(out, ensure_ascii=False) + "\n\nFix only what's listed and reply with the full JSON only.")
        res = C.call(p, job, model, effort)
        err = C.failed(res)
        if not err:
            try:
                out = C.json_reply(res.get("result", ""))
            except (ValueError, json.JSONDecodeError) as e:
                err = f"couldn't parse the reply: {e}"
        J.mark(job, "captions", "failed" if err else "done", kind="captions", round=rnd, model=model, error=err, **C.info(res))
        if err:
            raise SystemExit(err)
        v = _vio(out, brief, banned, source)
        hist.append(v)
        print(f"Round {rnd}: {len(v)} rule violations")
        if not v:
            break
    out["flagged"] = hist[-1]
    out["facts"] = facts
    (job / "captions.json").write_text(json.dumps(out, indent=1, ensure_ascii=False), encoding="utf-8")
    (job / "description.txt").write_text(out["description"].strip() + "\n", encoding="utf-8")
    for s in out["shots"]:
        print(f"  {s['id']}: " + (" | ".join(f"{c['t0']}-{c['t1']}s {c['headline']}" + (f" / {c['sub']}" if c.get('sub') else "") for c in s.get("cards", [])) or s.get("caption", "")))
    print(f"\nDescription:\n{out['description']}\n\nflagged: {len(out['flagged'])}" + "".join(f"\n  - {x}" for x in out["flagged"]))
    return 0
