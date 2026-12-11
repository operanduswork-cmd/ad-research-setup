"""M1 done-checks: compare a reviewed job's breakdown.json with remaker/tests/golden.json."""
from __future__ import annotations

import json
from collections import defaultdict
from pathlib import Path

GOLDEN = Path(__file__).parent / "tests" / "golden.json"


def _filled(v) -> bool:
    if isinstance(v, dict):
        return any(_filled(x) for x in v.values())
    if isinstance(v, list):
        return any(_filled(x) for x in v)
    return v not in (None, "", 0, False)


def run(job: Path, key: str) -> int:
    b = json.loads((job / "out" / "ref" / "breakdown.json").read_text(encoding="utf-8"))
    g = json.loads(GOLDEN.read_text(encoding="utf-8"))[key]
    ok = True

    # 1. labels
    print("1. Labels (merged vs golden)")
    want = g.get("shots") or {s["id"]: g["all_shots"] for s in b["shots"]}
    for s in b["shots"]:
        got, exp = s["base"]["label"], want.get(s["id"], "?")
        mark = "OK " if got == exp else "MISS"
        ok &= got == exp
        print(f"   {mark} {s['id']}: {got:<13} golden {exp}")
    if g.get("shot_count") and g["shot_count"] != len(b["shots"]):
        ok = False
        print(f"   MISS shot count {len(b['shots'])} vs golden {g['shot_count']}")

    # 2. review coverage
    rv = (b.get("analysis") or {}).get("review") or {}
    c2 = bool(rv) and rv.get("shots") == rv.get("of") and not rv.get("problems")
    ok &= c2
    print(f"2. Review coverage: {rv.get('shots')}/{rv.get('of')} shots, problems={rv.get('problems')}  {'OK' if c2 else 'MISS'}")

    # 3. fields M2 needs
    gaps = []
    for s in b["shots"]:
        r = s.get("review") or {}
        if not _filled(r.get("description")):
            gaps.append(f"{s['id']} description")
        n = r.get("narrative") or {}
        if not (_filled(n.get("role")) and _filled(n.get("point"))):
            gaps.append(f"{s['id']} narrative")
        if s["base"]["label"] == "live_action":
            a = r.get("aspects") or {}
            if not _filled((a.get("camera") or {}).get("camera_support")):
                gaps.append(f"{s['id']} camera_support")
            if not _filled((a.get("lighting") or {}).get("key_light")):
                gaps.append(f"{s['id']} key_light")
    story = b.get("review_story") or {}
    if not (_filled(story.get("summary")) and _filled(story.get("hook"))):
        gaps.append("story summary/hook")
    if not _filled(b.get("review_cast")):
        gaps.append("cast")
    for t in (b.get("packaging") or {}).get("text_cues", []) or []:
        if not t.get("kind"):
            gaps.append(f"text {t.get('id')} kind")
    ok &= not gaps
    print(f"3. Fields for M2: {'OK' if not gaps else 'MISSING ' + ', '.join(gaps)}")

    # 4. mix
    dur = defaultdict(float)
    for s in b["shots"]:
        dur[s["base"]["label"]] += float(s.get("duration") or (s.get("end", 0) - s.get("start", 0)))
    tot = sum(dur.values()) or 1
    mix = {k: round(100 * v / tot) for k, v in sorted(dur.items(), key=lambda kv: -kv[1])}
    print(f"4. Mix: {mix}   golden {g.get('mix', '(all ' + str(g.get('all_shots')) + ')')}")
    print(f"   Verdict: {b['summary']['verdict'][:220]}")
    print("\nALL CHECKS PASS" if ok else "\nSOME CHECKS MISS")
    return 0 if ok else 1
