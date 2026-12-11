"""Step 4: rewrite the spoken lines and on-screen text for the owner, same slots, no invented claims.

Claude drafts; this module enforces the rules in code (rules()). One fix round for violations, then anything
still wrong is flagged in rewrite.json instead of silently passing.
"""
from __future__ import annotations

import json
import math
import re
import time
from pathlib import Path

from . import claude as C
from . import job as J

CUE_KINDS = {"title", "label", "subtitle", "huazi"}
TEMPLATE_LABELS = {"code_render", "cg_3d", "screen_capture", "static_hold", "anim_2d"}
NEEDS = "NEEDS FROM OWNER:"
CLAIM_PAT = re.compile(
    r"\d|%|\baward|\bfeatured\b|\brated\b|\breviews?\b|\byears?\b|#1|\bbest\b|\btop\b|\bleading\b|\bnumber one\b|"
    r"\bguarantee|\bnational\b|\btrusted by\b|\bcertified\b|\baccredited\b|\binsured\b|\bdbs\b|\bvetted\b|\bchecked\b|"
    r"\bsame (cleaner|team|faces?)\b|\bfree\b|\bcheapest\b|\blowest\b|\bno\.? ?1\b", re.I)
US_UK = {"color": "colour", "colors": "colours", "organize": "organise", "organized": "organised",
         "organization": "organisation", "center": "centre", "centers": "centres", "favorite": "favourite",
         "honor": "honour", "labor": "labour", "neighbor": "neighbour", "neighborhood": "neighbourhood",
         "behavior": "behaviour", "specialize": "specialise", "specialized": "specialised", "analyze": "analyse",
         "customized": "customised", "sanitize": "sanitise", "sanitized": "sanitised", "apologize": "apologise",
         "prioritize": "prioritise", "optimize": "optimise", "realize": "realise", "recognized": "recognised"}
UK_US = {v: k for k, v in US_UK.items()}


def words(t: str) -> list[str]:
    return re.findall(r"[a-z0-9']+", (t or "").lower().replace("/", " "))


def grams(ws: list[str], n: int = 5) -> set[tuple]:
    return {tuple(ws[i:i + n]) for i in range(len(ws) - n + 1)}


def squash(t: str) -> str:
    return re.sub(r"[^a-z0-9]", "", (t or "").lower())


def source_slots(b: dict) -> tuple[list[dict], list[dict], float]:
    lines = [l for l in (b.get("speech") or {}).get("lines", []) if (l.get("text") or "").strip()]
    secs = sum(max(0.01, l["end"] - l["start"]) for l in lines) or 1
    wps = sum(len(words(l["text"])) for l in lines) / secs
    for i, l in enumerate(lines):
        l["i"] = i
        l["max_words"] = max(1, math.floor((l["end"] - l["start"]) * wps * 1.1))
    cues = []
    label_of = {s.get("index", i + 1): s["base"]["label"] for i, s in enumerate(b["shots"])}
    for t in (b.get("packaging") or {}).get("text_cues", []) or []:
        txt = (t.get("text") or "").strip()
        # "part of the picture" in a template shot is the template's own text (rebuilt with new words); in a
        # filmed shot it's a real sign or label in the footage, which we don't rewrite
        in_footage = t.get("part_of_picture") and label_of.get(t.get("shot")) not in TEMPLATE_LABELS
        if t.get("kind") in CUE_KINDS and not in_footage and len(re.findall(r"[A-Za-z]", txt)) >= 2:
            cues.append({"id": t["id"], "t0": t.get("t0"), "t1": t.get("t1"), "kind": t["kind"], "text": txt,
                         "max_chars": math.ceil(len(txt) * 1.25) + 3, "shot": t.get("shot")})
    return lines, cues, wps


def rules(draft: dict, lines: list[dict], cues: list[dict], brief: dict, banned: list[str], source_text: str) -> list[str]:
    """Return every rule violation as a short string 'where: what'. Empty list = clean."""
    v = []
    facts = facts_of(brief)
    src5 = grams(words(source_text))
    bans = [squash(x) for x in banned if x and squash(x)]
    uk = brief.get("country", "UK").upper() == "UK"
    got_lines = draft.get("lines") or []
    if len(got_lines) != len(lines):
        v.append(f"lines: got {len(got_lines)} lines, need exactly {len(lines)}")
    by_id = {c["id"]: c for c in cues}
    got_cues = {c.get("id"): c for c in draft.get("cues") or []}
    for cid in by_id:
        if cid not in got_cues:
            v.append(f"cue {cid}: missing (rewrite it, or skip it with a reason)")

    def check(where: str, text: str, claim, limit_words=None, limit_chars=None):
        t = (text or "").strip()
        if not t:
            v.append(f"{where}: empty")
            return
        sq = squash(t)
        for bn in bans:
            if bn in sq:
                v.append(f"{where}: contains the source brand/tagline")
        for aw in brief.get("avoid_words") or []:
            if aw and re.search(r"" + re.escape(aw.lower()) + r"", t.lower()):
                v.append(f"{where}: uses '{aw}', which the brand kit says to avoid")
        if t.upper().startswith(NEEDS):
            return
        ws = words(t)
        if limit_words and len(ws) > limit_words:
            v.append(f"{where}: {len(ws)} words, max {limit_words}")
        if limit_chars and len(t) > limit_chars:
            v.append(f"{where}: {len(t)} characters, max {limit_chars}")
        hit = grams(ws) & src5
        if hit:
            v.append(f"{where}: copies 5+ words from the source ('{' '.join(next(iter(hit)))}')")
        if claim is not None and not (isinstance(claim, int) and 0 <= claim < len(facts)):
            v.append(f"{where}: claim index {claim} is not in the facts list")
        if claim is None and CLAIM_PAT.search(t):
            v.append(f"{where}: sounds like a claim but cites no fact (cite a fact index, rephrase, or use '{NEEDS} ...')")
        wrong = US_UK if uk else UK_US
        for w in ws:
            if w in wrong:
                v.append(f"{where}: '{w}' should be '{wrong[w]}' ({'UK' if uk else 'US'} spelling)")
        if ("$" in t and uk) or ("£" in t and not uk):
            v.append(f"{where}: wrong currency for {'UK' if uk else 'US'}")

    for i, l in enumerate(got_lines):
        src = lines[i] if i < len(lines) else None
        check(f"line {i}", l.get("text"), l.get("claim"), src["max_words"] if src else None)
    for cid, c in got_cues.items():
        if cid not in by_id:
            v.append(f"cue {cid}: not a cue we asked for")
            continue
        if c.get("skip"):
            if not (c.get("reason") or "").strip():
                v.append(f"cue {cid}: skipped without a reason")
            continue
        check(f"cue {cid}", c.get("text"), c.get("claim"), limit_chars=by_id[cid]["max_chars"])
    return v


def facts_of(brief: dict) -> list[str]:
    f = [p for p in brief.get("proof", []) if p]
    if brief.get("offer"):
        f.append(brief["offer"])
    return f


PROMPT = """You are rewriting a video ad's script and on-screen text for a different business. The source ad gives only the STRUCTURE (slots, timing, what each beat does). Every word must be new and true for the new business.

New business brief:
{brief}

FACTS you may claim (cite by index in "claim"; anything else that sounds like a claim needs a fact or must become "{needs} <what the owner must supply>"):
{facts}

Rules (checked by code; violations are sent back):
1. Exactly {n_lines} spoken lines, one per source slot, in order. Each within its max_words.
2. Only the FACTS above may be claimed. When a source beat makes a claim the brief can't back (press logos, years in business, wages, review counts, awards, "featured on national media"), write "{needs} <what>" for that slot. Never invent a claim.
3. No run of 5 or more consecutive words from the source script or on-screen text. Never use the source brand or tagline: {banned}.
4. {country} English: {spelling}.
5. On-screen text: one entry per cue id below, about the same length (max_chars). Cues that are OCR junk or fragments duplicating another cue: {{"id": ..., "skip": true, "reason": "..."}}.
6. Keep each beat's job (hook, proof, CTA...) so the ad's story line survives. Use the brief's cta/website at the end where the source has its CTA.

Source spoken lines (slot timing, max_words, source text):
{lines}

Source on-screen text cues (id, time, kind, max_chars, source text; "/" = line break, keep line breaks similar):
{cues}

Reply with ONLY this JSON (no fences, no commentary):
{{"lines": [{{"i": 0, "text": "...", "claim": null}}], "cues": [{{"id": "text_001", "text": "...", "claim": null}}], "notes": "one sentence on the approach"}}
"claim" is the fact index the text relies on, or null.
"""

FIX = """Your rewrite broke these rules (checked by code):
{violations}

Here is your previous JSON:
{draft}

Fix ONLY what's listed, keep everything else, and reply with the full corrected JSON only."""


def run(job: Path, model: str = "opus", effort: str = "high") -> int:
    job = job.resolve()
    data = J.load(job)
    J.check_can_send(job, data)
    out = job / "out" / "ref"
    b = json.loads((out / "breakdown.json").read_text(encoding="utf-8"))
    brief_p = job / "brief.json"
    if not brief_p.is_file():
        raise SystemExit(f"{brief_p} missing")
    brief = json.loads(brief_p.read_text(encoding="utf-8"))
    lines, cues, wps = source_slots(b)
    banned = [x for x in (data.get("brand"), data.get("tagline")) if x]
    source_text = " ".join(l["text"] for l in lines) + " " + " ".join(c["text"] for c in cues)
    uk = brief.get("country", "UK").upper() == "UK"
    prompt = PROMPT.format(
        brief=json.dumps({k: v for k, v in brief.items() if k not in ("photos", "logo_path")}, indent=1, ensure_ascii=False),
        facts="\n".join(f"{i}: {f}" for i, f in enumerate(facts_of(brief))) or "(none)",
        needs=NEEDS, n_lines=len(lines), banned=", ".join(f'"{x}"' for x in banned) or "(none)",
        country="UK" if uk else "US",
        spelling="British spelling, £" if uk else "American spelling, $",
        lines="\n".join(f'{l["i"]}: {l["start"]:.2f}-{l["end"]:.2f}s, max_words {l["max_words"]}: "{l["text"]}"' for l in lines),
        cues="\n".join(f'{c["id"]}: {c["t0"]}-{c["t1"]}s, {c["kind"]}, max_chars {c["max_chars"]}: "{c["text"]}"' for c in cues),
    )
    wdir = job / "rewrite"
    wdir.mkdir(exist_ok=True)
    (wdir / "prompt.txt").write_text(prompt, encoding="utf-8")
    print(f"Rewriting {len(lines)} spoken lines + {len(cues)} on-screen cues ({model}, effort {effort})...")

    draft, history = None, []
    for rnd, p in enumerate([prompt, None], start=1):
        if rnd == 2:
            if not history[-1]["violations"]:
                break
            p = FIX.format(violations="\n".join(f"- {x}" for x in history[-1]["violations"]),
                           draft=json.dumps(draft, indent=1, ensure_ascii=False))
        res = C.call(p, job, model, effort)
        (wdir / f"claude_raw_{time.strftime('%Y%m%d-%H%M%S')}.json").write_text(
            json.dumps(res, indent=1, ensure_ascii=False), encoding="utf-8")
        err = C.failed(res)
        if not err:
            try:
                draft = C.json_reply(res.get("result", ""))
            except (ValueError, json.JSONDecodeError) as e:
                err = f"couldn't parse the reply: {e}"
        J.mark(job, "rewrite", "failed" if err else "done", kind="rewrite", round=rnd, model=model, error=err, **C.info(res))
        if err:
            print(err)
            if draft is None:
                return 1
            break
        vio = rules(draft, lines, cues, brief, banned, source_text)
        history.append({"round": rnd, "violations": vio})
        print(f"Round {rnd}: {len(vio)} rule violations")

    flagged = history[-1]["violations"] if history else ["no draft"]
    facts = facts_of(brief)
    got_lines = draft.get("lines") or []
    got_cues = {c.get("id"): c for c in draft.get("cues") or []}
    result = {
        "brief": brief, "demo": bool(brief.get("demo")), "source_brand": banned, "words_per_second": round(wps, 2),
        "lines": [{"start": l["start"], "end": l["end"], "max_words": l["max_words"], "source": l["text"],
                   "text": (got_lines[l["i"]] if l["i"] < len(got_lines) else {}).get("text", ""),
                   "claim": (got_lines[l["i"]] if l["i"] < len(got_lines) else {}).get("claim")} for l in lines],
        "cues": [{**c, "source": c.pop("text"), **{k: got_cues.get(c["id"], {}).get(k) for k in ("text", "claim", "skip", "reason")}}
                 for c in [dict(x) for x in cues]],
        "facts": facts, "notes": draft.get("notes"), "rounds": history, "flagged": flagged,
    }
    (job / "rewrite.json").write_text(json.dumps(result, indent=1, ensure_ascii=False), encoding="utf-8")
    print("\nNew script:")
    for l in result["lines"]:
        print(f"  {l['start']:5.2f}-{l['end']:5.2f}  {l['text']}")
    print(f"\nFlagged after fix round: {len(flagged)}" + ("".join(f"\n  - {x}" for x in flagged) if flagged else ""))
    return 0
