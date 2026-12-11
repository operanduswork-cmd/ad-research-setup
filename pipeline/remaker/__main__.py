"""python -m remaker <command> <job_dir> ..."""
import argparse
import sys
from pathlib import Path


def main() -> int:
    # Windows writes redirected output as cp1252 and crashes on Claude's arrows and quotes: always UTF-8.
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass
    ap = argparse.ArgumentParser(prog="remaker")
    sub = ap.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("review", help="Claude reviews the frames (subscription via claude -p), then apply-review")
    r.add_argument("job", type=Path)
    r.add_argument("--model", default="opus")
    r.add_argument("--effort", default="high", choices=["low", "medium", "high", "xhigh", "max"])
    c = sub.add_parser("check", help="M1 done-checks against remaker/tests/golden.json")
    c.add_argument("job", type=Path)
    c.add_argument("golden", help="key in golden.json, e.g. c-corporate-clean")
    for name, hlp in (("rewrite", "rewrite script + on-screen text for brief.json (rules enforced in code)"),
                      ("plan", "rewrite (if needed) + filming plan -> plan.json + plan.html")):
        p = sub.add_parser(name, help=hlp)
        p.add_argument("job", type=Path)
        p.add_argument("--model", default="opus")
        p.add_argument("--effort", default="high", choices=["low", "medium", "high", "xhigh", "max"])
    br = sub.add_parser("brief", help="write <job>/brief.json from a brand kit (brands/<slug>)")
    br.add_argument("job", type=Path)
    br.add_argument("--brand", required=True)
    br.add_argument("--product")
    ex = sub.add_parser("export", help="write <job>/export/ (rows + files) for the dashboard")
    ex.add_argument("job", type=Path)
    sy = sub.add_parser("sync", help="export, then push the job to the dashboard (DATABASE_URL + BLOB token via .env.local or env)")
    sy.add_argument("job", type=Path)
    pr = sub.add_parser("prompts", help="write per-shot image + video prompts for the brand (free)")
    pr.add_argument("job", type=Path)
    pr.add_argument("--model", default="opus")
    cp = sub.add_parser("captions", help="on-screen cards/captions + post description (free)")
    cp.add_argument("job", type=Path)
    cp.add_argument("--model", default="opus")
    am = sub.add_parser("assemble", help="cut clips + brand cards onto the source timeline -> final.mp4 (draft.mp4 if clips are missing)")
    am.add_argument("job", type=Path)
    am.add_argument("--music", type=Path)
    gn = sub.add_parser("generate", help="start frames + clips on Higgsfield. Dry run (prices only) unless --yes")
    gn.add_argument("job", type=Path)
    gn.add_argument("--shots", nargs="*")
    gn.add_argument("--video", default="kling", choices=["kling", "seedance"])
    gn.add_argument("--yes", action="store_true", help="actually spend (still limited by HIGGSFIELD_SPEND_CAP)")
    ds = sub.add_parser("discover", help="campaign -> competitor ads from Meta Ad Library (Apify, capped) -> ranked list")
    ds.add_argument("campaign", type=Path)
    ds.add_argument("--refresh", action="store_true", help="ignore cached results (paid Apify steps run again)")
    dr = sub.add_parser("drafts", help="top ranked ads -> reverse engineer + rewrite + plan for the campaign's brand (free)")
    dr.add_argument("campaign", type=Path)
    dr.add_argument("--top", type=int)
    sc = sub.add_parser("sync-campaign", help="push a scouted campaign (ranked ads, strips, videos) to the dashboard")
    sc.add_argument("campaign", type=Path)
    sc.add_argument("--export-only", action="store_true")
    jb = sub.add_parser("job", help="run one dashboard Ad Wizard job here, in its mode (breakdown or make)")
    jb.add_argument("job_id", type=int)
    bf = sub.add_parser("backfill", help="every relevant ad the scout didn't watch -> video + strip + transcript -> relevant.json")
    bf.add_argument("campaign", type=Path)
    bf.add_argument("--limit", type=int, help="fetch fresh links for at most N ads (Apify)")
    bf.add_argument("--dry-run", action="store_true", help="print what would be fetched and the cap; spend nothing")
    bf.add_argument("--refresh-media", action="store_true", help="redo strips + transcripts for ads already done")
    for name, hlp in (("runner", "laptop runner: Ad Wizard jobs, then queued scouts from the dashboard (polls every 30 s)"),
                      ("scout-runner", "alias of runner")):
        sr = sub.add_parser(name, help=hlp)
        sr.add_argument("--once", action="store_true", help="run at most one queued job or campaign, then exit")
    a = ap.parse_args()
    from . import env
    env.load()
    if a.cmd == "sync-campaign":
        from .campaign_export import run as export_campaign
        from .sync import push
        ex = export_campaign(a.campaign)
        return 0 if a.export_only else push(ex)
    if a.cmd == "job":
        from .worker import run as run_job
        print(run_job(a.job_id))
        return 0
    if a.cmd == "backfill":
        from .discover import backfill
        return backfill(a.campaign, a.refresh_media, a.limit, a.dry_run)
    if a.cmd in ("runner", "scout-runner"):
        from .scout_runner import main as runner
        return runner(once=a.once)
    if a.cmd == "discover":
        from .discover import discover
        return discover(a.campaign, a.refresh)
    if a.cmd == "drafts":
        from .discover import drafts
        return drafts(a.campaign, a.top)
    if a.cmd == "prompts":
        from .swap import run
        return run(a.job, model=a.model)
    if a.cmd == "captions":
        from .captions import run
        return run(a.job, model=a.model)
    if a.cmd == "assemble":
        from .assemble import run
        return run(a.job, music=a.music)
    if a.cmd == "generate":
        from .generate import run
        return run(a.job, a.shots, a.video, a.yes)
    if a.cmd == "brief":
        from .brand import write_brief
        print(write_brief(a.job.resolve(), a.brand, a.product))
        return 0
    if a.cmd == "export":
        from .export import run
        return run(a.job)
    if a.cmd == "sync":
        from .sync import run
        return run(a.job)
    if a.cmd == "rewrite":
        from .rewrite import run
        return run(a.job, model=a.model, effort=a.effort)
    if a.cmd == "plan":
        from .plan import run
        return run(a.job, model=a.model, effort=a.effort)

    if a.cmd == "review":
        from .review import run
        return run(a.job, model=a.model, effort=a.effort)
    if a.cmd == "check":
        from .check import run
        return run(a.job, a.golden)
    return 2


if __name__ == "__main__":
    sys.exit(main())
