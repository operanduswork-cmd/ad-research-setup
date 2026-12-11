"""Step 5: the owner's "your version" plan -> plan.json (for the dashboard) + plan.html (one light page).

Facts (timing, labels, camera, light, tempo, caption style) come from breakdown.json. One Claude call turns each
source shot into directions the owner can film with their own business. Code enforces: no shot is "keep original",
live/AI shots are film-it-yourself in plan mode, template shots are rebuilt with the owner's logo/colours/words.
"""
from __future__ import annotations

import html
import json
import shutil
import time
from collections import Counter
from pathlib import Path

from . import claude as C
from . import job as J
from . import rewrite as RW

ZH = {"特写": "close-up", "近景": "medium close-up", "中景": "medium shot", "全景": "wide shot", "远景": "extreme wide shot",
      "平视": "eye level", "略俯拍": "slightly high angle", "俯拍": "high angle", "顶拍": "top-down", "略仰拍": "slightly low angle",
      "仰拍": "low angle", "手持自拍（前置镜头）": "handheld selfie (front camera)", "他人手持": "handheld by someone else",
      "三脚架/支架固定": "tripod / fixed mount", "稳定器": "gimbal", "桌面俯拍支架": "overhead desk rig", "无法判断": "can't tell",
      "手机前置广角": "phone front wide lens", "手机后置主摄": "phone main camera", "手机长焦": "phone telephoto",
      "相机人像/长焦": "camera portrait / telephoto lens", "正常": "normal speed", "慢动作": "slow motion",
      "延时摄影": "time-lapse", "变速": "speed ramp", "倒放": "reversed", "室内": "indoor", "户外": "outdoor",
      "白天": "daytime", "夜晚": "night", "柔光": "soft light", "硬光": "hard light", "混合": "mixed", "暖": "warm",
      "冷": "cool", "中性": "neutral", "；": "; ", "，": ", "}
FILM_LABELS = {"live_action", "ai_video", "avatar", "stop_motion", "film_footage", "still_motion"}
MODE_FILM = "Film it yourself (or licence your own stock)"
MODE_BUILD = "Rebuild as a template with your logo, colours and words"


def en(v) -> str:
    s = str(v or "").strip()
    for k in sorted(ZH, key=len, reverse=True):
        s = s.replace(k, ZH[k])
    return s


def shot_facts(b: dict) -> list[dict]:
    out = []
    for s in b["shots"]:
        r = s.get("review") or {}
        a = r.get("aspects") or {}
        tool = {k: ((s.get("aspects") or {}).get(k) or {}).get("result") or {} for k in ("framing", "camera", "lighting")}
        cam, lit, fr = a.get("camera") or {}, a.get("lighting") or {}, a.get("framing") or {}
        label = s["base"]["label"]
        out.append({
            "id": s["id"], "start": round(s["start"], 2), "end": round(s["end"], 2), "seconds": round(s["end"] - s["start"], 1),
            "label": label, "mode": MODE_FILM if label in FILM_LABELS else MODE_BUILD,
            "source_description": r.get("description", ""),
            "role": (r.get("narrative") or {}).get("role", ""), "point": (r.get("narrative") or {}).get("point", ""),
            "camera": "; ".join(x for x in (en(fr.get("shot_size") or tool["framing"].get("shot_size")),
                                            en(fr.get("camera_angle") or tool["framing"].get("camera_angle")),
                                            en(cam.get("camera_support")), en(cam.get("lens")), en(cam.get("speed"))) if x),
            "light": "; ".join(x for x in (en(lit.get("location")), en(lit.get("key_light")), en(lit.get("light_quality")),
                                           en(lit.get("lighting_setup"))) if x),
            "assets": [e.get("description", "") for e in r.get("embedded_assets") or []],
        })
    return out


def caption_style(b: dict) -> dict:
    cues = [t for t in (b.get("packaging") or {}).get("text_cues", []) if t.get("kind") in RW.CUE_KINDS]
    kinds = Counter(t["kind"] for t in cues)
    fills = Counter((t.get("style") or {}).get("fill_name") for t in cues if (t.get("style") or {}).get("fill_name"))
    return {"kinds": dict(kinds), "source_colours": [c for c, _ in fills.most_common(3)]}


PROMPT = """You are writing a filming plan so a small business owner can make THEIR OWN version of an ad. The source ad gives only structure, pace and shot types. Nothing from it is reused.

Business brief:
{brief}

For each source shot below write directions for the owner's version:
- "what": what to film or build, adapted to this business (their staff, premises, customers, service, offer). Concrete enough to shoot from: subject, action, setting, props.
- "props": short list of what to have ready.
- "needs": anything the owner must supply for this shot (a logo file, a photo, a real customer who agreed to be filmed, a fact), or [].
Rules:
- Mode is fixed per shot (given). Film shots are filmed by the owner with their real people/places, or their own licensed stock. Template shots are rebuilt with the owner's logo, colours ({colours}) and the NEW on-screen text given.
- Never plan AI-made people or places standing in for the owner's real staff, customers, premises or before/after results.
- Don't copy the source's people, brand, claims or exact lines.
Also write:
- "music": tempo {bpm} BPM; describe the mood/genre to search for in a royalty-free library (1 sentence).
- "caption_style": how the captions should look using the owner's colours (1-2 sentences; source used {cap_kinds} in {cap_colours}).

Shots (id, seconds, mode, story role and point, what the SOURCE showed, camera, light, new spoken line(s) and on-screen text over this shot):
{shots}

Reply with ONLY JSON:
{{"shots": [{{"id": "shot_001", "what": "...", "props": ["..."], "needs": ["..."]}}], "music": "...", "caption_style": "..."}}
"""


def dedupe_needs(needs: list[str]) -> list[str]:
    """Merge the same ask across shots: 'shot_001: logo file' + 'shot_005: logo file' -> 'logo file (shot_001, shot_005)'."""
    order, where = [], {}
    for n in needs:
        sid, _, what = n.partition(": ") if n.startswith("shot_") else ("", "", n)
        key = what.strip().lower().rstrip(".")
        if "logo" in key:
            key, what = "logo", "Your logo (PNG with a transparent background)"
        if key not in where:
            order.append((key, what.strip()))
            where[key] = []
        sid = sid.replace("shot_", "shot ")
        if sid and sid not in where[key]:
            where[key].append(sid)
    return [w + (f" ({', '.join(where[k])})" if where[k] else "") for k, w in order]


def lines_in(items: list[dict], s: dict, a: str = "start", z: str = "end") -> list[dict]:
    return [x for x in items if x.get(a) is not None and x[a] < s["end"] and x[z] > s["start"]]


def build(job: Path, model: str = "opus", effort: str = "high") -> dict:
    data = J.load(job)
    out = job / "out" / "ref"
    b = json.loads((out / "breakdown.json").read_text(encoding="utf-8"))
    rw = json.loads((job / "rewrite.json").read_text(encoding="utf-8"))
    brief = rw["brief"]
    shots = shot_facts(b)
    for s in shots:
        s["new_lines"] = [l["text"] for l in lines_in(rw["lines"], s)]
        s["new_text"] = [c["text"] for c in lines_in(rw["cues"], s, "t0", "t1") if not c.get("skip") and c.get("text")]
    bpm = round(float((b.get("audio") or {}).get("tempo_bpm") or 0)) or None
    cap = caption_style(b)
    prompt = PROMPT.format(
        brief=json.dumps({k: v for k, v in brief.items() if k not in ("photos", "logo_path")}, indent=1, ensure_ascii=False),
        colours=", ".join(brief.get("colours") or []) or "their brand colours", bpm=bpm or "?",
        cap_kinds=", ".join(cap["kinds"]) or "captions", cap_colours=", ".join(cap["source_colours"]) or "?",
        shots="\n".join(json.dumps({k: s[k] for k in ("id", "seconds", "mode", "role", "point", "source_description", "camera",
                                                      "light", "new_lines", "new_text")}, ensure_ascii=False) for s in shots))
    pdir = job / "plan"
    pdir.mkdir(exist_ok=True)
    (pdir / "prompt.txt").write_text(prompt, encoding="utf-8")
    print(f"Writing shot directions for {len(shots)} shots ({model})...")
    res = C.call(prompt, job, model, effort)
    (pdir / f"claude_raw_{time.strftime('%Y%m%d-%H%M%S')}.json").write_text(json.dumps(res, indent=1, ensure_ascii=False), encoding="utf-8")
    err = C.failed(res)
    d = {}
    if not err:
        try:
            d = C.json_reply(res.get("result", ""))
        except (ValueError, json.JSONDecodeError) as e:
            err = f"couldn't parse the reply: {e}"
    J.mark(job, "plan", "failed" if err else "done", kind="plan", model=model, error=err, **C.info(res))
    if err:
        raise SystemExit(err)
    by = {x.get("id"): x for x in d.get("shots") or []}

    thumbs = pdir / "ref"
    thumbs.mkdir(exist_ok=True)
    needs = []
    for s in shots:
        g = by.get(s["id"], {})
        s["what"], s["props"], s["needs"] = g.get("what", ""), g.get("props") or [], g.get("needs") or []
        assert s["mode"] in (MODE_FILM, MODE_BUILD)  # never "keep original" in plan mode
        src = out / "shots" / f"{s['id']}_first.jpg"
        if src.is_file():
            shutil.copy(src, thumbs / src.name)
            s["reference_thumb"] = f"plan/ref/{src.name}"
        needs += [f"{s['id']}: {n}" for n in s["needs"]]
    needs += [f"Script {l['start']:.1f}s: {l['text'][len(RW.NEEDS):].strip()}" for l in rw["lines"] if l["text"].upper().startswith(RW.NEEDS)]
    needs += [f"On-screen text {c['id']}: {c['text'][len(RW.NEEDS):].strip()}" for c in rw["cues"]
              if (c.get("text") or "").upper().startswith(RW.NEEDS)]
    if not brief.get("logo_path"):
        needs.append("Your logo (PNG with a transparent background)")
    if not brief.get("phone"):
        needs.append("The phone number to show (optional)")
    needs = dedupe_needs(needs)

    plan = {
        "business": brief.get("business_name"), "country": brief.get("country"), "demo": bool(brief.get("demo")),
        "source": {"brand": data.get("brand"), "url": data.get("source")},
        "duration": round(b["shots"][-1]["end"], 1), "summary": (b.get("review_story") or {}).get("summary", ""),
        "shots": shots, "facts": rw["facts"],
        "script": [{"start": l["start"], "end": l["end"], "text": l["text"],
                    "fact": rw["facts"][l["claim"]] if isinstance(l.get("claim"), int) and l["claim"] < len(rw["facts"]) else None}
                   for l in rw["lines"]],
        "captions": [{"t0": c["t0"], "t1": c["t1"], "kind": c["kind"], "text": c["text"]} for c in rw["cues"] if not c.get("skip")],
        "caption_style": d.get("caption_style", ""), "music": {"bpm": bpm, "mood": d.get("music", "")},
        "shooting_notes": (b.get("shooting_plan") or {}).get("steps", []), "gear": (b.get("shooting_plan") or {}).get("gear", []),
        "needs_from_owner": needs, "flagged": rw.get("flagged", []),
    }
    (job / "plan.json").write_text(json.dumps(plan, indent=1, ensure_ascii=False), encoding="utf-8")
    (job / "plan.html").write_text(render(plan), encoding="utf-8")
    return plan


def render(p: dict) -> str:
    e = lambda x: html.escape(str(x or ""))
    demo = '<p class="demo">DEMO: fictional business. Every fact marked DEMO DATA is made up for testing.</p>' if p["demo"] else ""
    rows = []
    for s in p["shots"]:
        thumb = (f'<figure><img src="{e(s["reference_thumb"])}" alt=""><figcaption>reference (not yours to use)</figcaption></figure>'
                 if s.get("reference_thumb") else "")
        lst = lambda xs: "".join(f"<li>{e(x)}</li>" for x in xs)
        rows.append(f"""<section class="shot"><div class="meta"><b>{e(s['id'].replace('shot_', 'Shot '))}</b>
<span>{s['start']:.1f}–{s['end']:.1f}s · {s['seconds']}s</span><span class="role">{e(s['role'])}</span></div>
<div class="body"><p class="mode">{e(s['mode'])}</p><p>{e(s['what'])}</p>
{'<p><b>Say:</b> ' + e(' / '.join(s['new_lines'])) + '</p>' if s['new_lines'] else ''}
{'<p><b>On screen:</b> ' + e(' · '.join(s['new_text'])) + '</p>' if s['new_text'] else ''}
<p class="small"><b>Camera:</b> {e(s['camera']) or '-'}<br><b>Light:</b> {e(s['light']) or '-'}</p>
{'<p class="small"><b>Have ready:</b></p><ul>' + lst(s['props']) + '</ul>' if s['props'] else ''}</div>{thumb}</section>""")
    script = "".join(f"<tr><td>{l['start']:.1f}–{l['end']:.1f}s</td><td>{e(l['text'])}"
                     f"{' <span class=tag>' + e(l['fact']) + '</span>' if l['fact'] else ''}</td></tr>" for l in p["script"])
    caps = "".join(f"<tr><td>{c['t0']}–{c['t1']}s</td><td>{e(c['kind'])}</td><td>{e(c['text'])}</td></tr>" for c in p["captions"])
    needs = "".join(f"<li>{e(n)}</li>" for n in p["needs_from_owner"]) or "<li>Nothing</li>"
    flags = ("<h2>Check before filming</h2><ul>" + "".join(f"<li>{e(f)}</li>" for f in p["flagged"]) + "</ul>") if p["flagged"] else ""
    return f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Your version: {e(p['business'])}</title><style>
body{{font:16px/1.5 system-ui,sans-serif;max-width:860px;margin:0 auto;padding:24px 16px;color:#1d1d1f;background:#fff}}
h1{{font-size:26px;margin:0 0 4px}}h2{{margin-top:36px;font-size:19px}}.sub{{color:#666;margin:0 0 16px}}
.demo{{background:#fff4d6;border:1px solid #f0d58a;padding:8px 12px;border-radius:8px}}
.shot{{display:grid;grid-template-columns:150px 1fr 150px;gap:16px;border-top:1px solid #eee;padding:16px 0}}
.meta{{display:flex;flex-direction:column;gap:4px;font-size:14px}}.role{{color:#0a7c66;text-transform:uppercase;font-size:12px}}
.mode{{font-weight:600;margin-top:0}}.small{{font-size:14px;color:#444}}ul{{margin:4px 0 0;padding-left:20px;font-size:14px}}
figure{{margin:0}}img{{width:150px;border-radius:6px;opacity:.85}}figcaption{{font-size:11px;color:#888}}
table{{border-collapse:collapse;width:100%;font-size:15px}}td{{border-top:1px solid #eee;padding:6px 8px;vertical-align:top}}
td:first-child{{white-space:nowrap;color:#666}}.tag{{font-size:11px;background:#eef6f3;color:#0a7c66;padding:1px 6px;border-radius:4px}}
@media(max-width:640px){{.shot{{grid-template-columns:1fr}}img{{width:100%}}}}
</style></head><body>
<h1>Your version: {e(p['business'])}</h1>
<p class="sub">{p['duration']}s ad · {len(p['shots'])} shots · structure taken from a reference ad; every word, face and logo is yours.</p>{demo}
<h2>Shot list</h2>{''.join(rows)}
<h2>Script (voice-over, with timings)</h2><table>{script}</table>
<h2>On-screen text</h2><p class="small">{e(p['caption_style'])}</p><table>{caps}</table>
<h2>Music</h2><p>{e(p['music']['bpm'])} BPM. {e(p['music']['mood'])}</p>
<h2>How to shoot it</h2><ul>{''.join(f'<li>{e(x)}</li>' for x in p['shooting_notes'] + p['gear'])}</ul>
<h2>NEEDS FROM OWNER</h2><ul>{needs}</ul>{flags}
</body></html>"""


def run(job: Path, model: str = "opus", effort: str = "high") -> int:
    job = job.resolve()
    J.check_can_send(job, J.load(job))
    if not (job / "brief.json").is_file():
        raise SystemExit(f"{job / 'brief.json'} missing")
    if not (job / "rewrite.json").is_file():
        rc = RW.run(job, model, effort)
        if rc:
            return rc
    p = build(job, model, effort)
    print(f"\nPlan: {job / 'plan.html'}\nNeeds from owner: {len(p['needs_from_owner'])} items; flagged rewrite issues: {len(p['flagged'])}")
    return 0
