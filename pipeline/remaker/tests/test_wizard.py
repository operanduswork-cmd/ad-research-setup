"""Ad Wizard: a breakdown job stops after the free breakdown + sync (status ready); a make job still reaches the gate.
Also: a breakdown's export has a generations row with no video, keyed so two ads from one advertiser can't collide.

Offline: every database, Claude, Higgsfield and sync call is replaced by a fake. JB.connect raises, so a path the
fakes miss fails loudly instead of reaching Neon. Patches are restored in `finally` (run_all shares one process).
"""
import json
import shutil
import tempfile
from pathlib import Path

from remaker import assemble as A
from remaker import captions as CAP
from remaker import discover as D
from remaker import env
from remaker import export as EX
from remaker import generate as G
from remaker import higgsfield as H
from remaker import jobs as JB
from remaker import swap as SW
from remaker import sync as SY
from remaker import worker as W


class Patch:
    def __init__(self):
        self.saved = []

    def set(self, obj, name, value):
        self.saved.append((obj, name, getattr(obj, name)))
        setattr(obj, name, value)

    def undo(self):
        for obj, name, value in reversed(self.saved):
            setattr(obj, name, value)


def _no_db():
    raise AssertionError("test reached the real database")


def _run(mode, price=5.0, auto_approve=2.0, was="queued"):
    """Run worker.run(7) with fakes; returns (result, calls, updates, job dir)."""
    tmp = Path(tempfile.mkdtemp(prefix="wizard-"))
    calls, updates = [], []
    p = Patch()

    def rec(name, ret=0):
        def f(*a, **k):
            calls.append(name)
            return ret
        return f

    def draft_one(c, a, on_step=None):
        calls.append("draft_one")
        on_step and on_step("reverse engineer")
        return tmp / "job"

    try:
        p.set(JB, "connect", _no_db)
        p.set(JB, "claim", lambda job_id: {"id": job_id, "campaign": "camp", "ad_id": "123", "mode": mode, "was": was})
        p.set(JB, "get", lambda job_id: None)
        p.set(JB, "campaign", lambda slug: {"slug": slug, "config": {"slug": slug, "brand": "b"},
                                            "auto_approve_usd": auto_approve})
        p.set(JB, "scout_ad", lambda slug, ad_id: {"data": {"ad_id": ad_id, "page": "P"}, "video": None})
        p.set(JB, "update", lambda job_id, **f: updates.append(f))
        p.set(JB, "step", lambda job_id, name: calls.append(f"step:{name}"))
        p.set(env, "load", lambda: None)
        p.set(W, "ensure_brand", lambda slug: None)
        p.set(W, "fetch_blob", rec("fetch_blob"))
        p.set(D, "job_dir", lambda c, a: tmp / "job")
        p.set(D, "folder", lambda c: tmp / "camp")
        p.set(D, "draft_one", draft_one)
        p.set(SY, "run", rec("sync"))
        p.set(SW, "run", rec("prompts"))
        p.set(CAP, "run", rec("captions"))
        p.set(G, "quote", lambda jd: (calls.append("quote"), {"total": price})[1])
        p.set(G, "run", rec("higgsfield"))
        p.set(A, "run", rec("assemble"))
        p.set(H, "cap", lambda: 10.0)
        p.set(H, "spent", lambda: 0.0)
        out = W.run(7)
    finally:
        p.undo()
        shutil.rmtree(tmp, ignore_errors=True)
    return out, calls, updates, tmp / "job"


def test_breakdown_mode_stops_at_ready_without_paid_steps():
    out, calls, updates, jd = _run("breakdown")
    assert "breakdown ready" in out, out
    assert "draft_one" in calls and "sync" in calls
    for paid in ("prompts", "captions", "quote", "higgsfield", "assemble"):
        assert paid not in calls, (paid, calls)
    assert {"generation_id": jd.name} in updates
    assert updates[-1]["status"] == "ready" and updates[-1]["step"] == "breakdown ready"
    assert calls.index("draft_one") < calls.index("sync")


def test_make_mode_still_reaches_the_gate():
    out, calls, updates, _ = _run("make", price=5.0, auto_approve=2.0)
    assert "needs approval" in out, out
    assert "draft_one" in calls and "prompts" in calls and "captions" in calls and "quote" in calls
    assert "higgsfield" not in calls and "assemble" not in calls
    assert updates[-1]["status"] == "needs_approval"


def test_make_mode_under_the_limit_builds_the_video():
    out, calls, updates, _ = _run("make", price=1.0, auto_approve=2.0)
    assert "higgsfield" in calls and "assemble" in calls
    assert updates[-1]["status"] == "failed"  # fakes make no final.mp4: the card says clips are missing


def test_old_rows_without_mode_are_full_makes():
    out, calls, _, _ = _run(None, price=5.0, auto_approve=2.0)
    assert "quote" in calls and "needs approval" in out


def test_unknown_mode_fails_before_any_step():
    out, calls, updates, _ = _run("brekdown")
    assert ": failed" in out and "unknown job mode" in out, out
    assert not calls, calls
    assert updates[-1]["status"] == "failed"


def _breakdown_job(root: Path, name: str, page: str, meta_id: str) -> Path:
    jd = root / name
    (jd / "out" / "ref").mkdir(parents=True)
    shot = {"id": "s01", "index": 0, "start": 0.0, "end": 2.5, "base": {"label": "talking_head", "confidence": 0.9},
            "review": {"description": "owner talks to camera", "narrative": {"role": "hook", "point": "trust"}}}
    (jd / "out" / "ref" / "breakdown.json").write_text(json.dumps({"lang": "en", "shots": [shot], "summary": {}}),
                                                       encoding="utf-8")
    (jd / "job.json").write_text(json.dumps({"video": str(jd / f"{page}.mp4"), "source": "https://lib/x", "brand": page,
                                             "competitor_ad": {"ad_id": meta_id, "page": page}}), encoding="utf-8")
    (jd / "brief.json").write_text(json.dumps({"business_name": "Acme Clean"}), encoding="utf-8")
    (jd / "rewrite.json").write_text(json.dumps({"lines": [], "cues": []}), encoding="utf-8")
    (jd / "plan.json").write_text(json.dumps({"shots": [{"id": "s01"}]}), encoding="utf-8")
    return jd


def test_breakdown_export_has_generation_row_and_per_ad_id():
    root = Path(tempfile.mkdtemp(prefix="wizard-export-"))
    try:
        rows = []
        for meta_id in ("111", "222"):  # two ads from the same advertiser page
            jd = _breakdown_job(root, f"camp-{meta_id}", "new-world", meta_id)
            assert EX.run(jd) == 0
            rows.append(json.loads((jd / "export" / "data.json").read_text(encoding="utf-8")))
        ids = [r["source_ad"]["id"] for r in rows]
        assert ids == ["camp-111", "camp-222"], ids
        for r in rows:
            g = r["generation"]
            assert g and g["id"] == r["job"] and g["ad_id"] == r["source_ad"]["id"]
            assert g["status"] == "plan" and g["final_video"] is None
            assert r["shots"] and r["shots"][0]["ad_id"] == r["source_ad"]["id"]
    finally:
        shutil.rmtree(root, ignore_errors=True)
