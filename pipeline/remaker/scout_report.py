"""campaigns/<slug>/report.html: local landscape + "remake these" + "steal the hook" + what was watched and skipped."""
from __future__ import annotations

import html
from pathlib import Path

from . import judge as JG

CSS = """
:root{--bg:#f6f5f1;--card:#fff;--ink:#1d1d1f;--mute:#6b6b70;--line:#e4e2dc;--good:#0e7c66;--warn:#b26b00;--bad:#a33}
@media (prefers-color-scheme:dark){:root{--bg:#141414;--card:#1e1e1f;--ink:#eee;--mute:#9a9aa0;--line:#333;--good:#4fc3a1;--warn:#e0a040;--bad:#e07070}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,Segoe UI,sans-serif}
main{max-width:1100px;margin:0 auto;padding:24px 16px 64px}h1{font-size:26px;margin:0 0 4px}h2{font-size:19px;margin:36px 0 10px}
.sub{color:var(--mute)}.stats{display:flex;flex-wrap:wrap;gap:10px;margin:18px 0}.stat{background:var(--card);border:1px solid var(--line);
border-radius:10px;padding:10px 14px}.stat b{display:block;font-size:22px}.card{background:var(--card);border:1px solid var(--line);
border-radius:12px;padding:14px;margin:12px 0}.card h3{margin:0 0 2px;font-size:17px}.strip{width:100%;border-radius:8px;margin:10px 0;display:block}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0}.chip{border:1px solid var(--line);border-radius:999px;padding:2px 9px;font-size:13px}
.why{margin:6px 0}.steal{color:var(--good);font-weight:600}table{width:100%;border-collapse:collapse;background:var(--card);
border:1px solid var(--line);border-radius:10px;overflow:hidden;font-size:14px}th,td{text-align:left;padding:7px 10px;border-bottom:1px solid var(--line)}
th{color:var(--mute);font-weight:600}.yes{color:var(--good);font-weight:600}.no{color:var(--mute)}a{color:inherit}
details{margin-top:10px}summary{cursor:pointer;color:var(--mute)}.tablewrap{overflow-x:auto}
"""


def e(x) -> str:
    return html.escape(str(x if x is not None else ""))


def card(r: dict, kind: str) -> str:
    w = r["judge"]
    chips = [f"running {r['days']} days", f"{r['variants']} versions" if r["variants"] > 1 else "",
             f"{r['page_live_ads']} live ads", f"{r.get('seconds', 0):.0f}s {r.get('w')}x{r.get('h')}",
             "local competitor" if r.get("local") else "", f"button: {r['cta']}" if r.get("cta") else "",
             "home market" if r.get("market") == "home" else f"abroad: {r.get('market')}"]
    if r.get("listing"):
        li = r["listing"]
        chips.append(f"Maps listing: {li.get('name')} {li.get('rating') or ''}★ ({li.get('reviews') or 0} reviews)")
    scores = " · ".join(f"{k} {w.get(k, '-')}/5" for k in ("fit", "relevance", "hook", "offer", "cta", "production", "mute"))
    return f"""<div class="card"><h3>{e(r['page'])}</h3><div class="sub">{e(r.get('service'))} · score {r['score']:.2f}</div>
<img class="strip" src="frames/{e(r['ad_id'])}.jpg" alt="frames from {e(r['page'])}'s ad">
<div class="chips">{''.join(f'<span class="chip">{e(c)}</span>' for c in chips if c)}</div>
<div class="sub">{e(scores)}</div>
<p class="why"><b>Match to your ad:</b> {e(w.get('fit_why'))}</p><p class="why">{e(w.get('why'))}</p><p class="steal">{'Remake: ' if kind == 'remake' else 'Take: '}{e(w.get('steal'))}</p>
<a href="{e(r['library_url'])}">See it in Meta's Ad Library</a></div>"""


def place_row(p: dict) -> str:
    fb = f'<a href="{e(p["facebook"])}">page</a>' if p.get("facebook") else '<span class="no">none found</span>'
    if p.get("ads_live"):
        longest = f", longest {p['longest_days']} days" if p.get("longest_days") else ""
        ads = f'<td class="yes">{p["ads_live"]} live{longest}</td>'
    else:
        ads = '<td class="no">no</td>'
    rating = f"{e(p.get('rating') or '')} ({e(p.get('reviews'))})"
    return f"<tr><td>{e(p['name'])}</td><td>{e(p.get('category'))}</td><td>{rating}</td><td>{fb}</td>{ads}</tr>"


def render(work: Path, c: dict, prof: dict, places: list[dict], ranked: dict) -> Path:
    s = ranked.get("stats", {})
    adv = [p for p in places if p.get("ads_live")]
    rows = "".join(place_row(p) for p in sorted(places, key=lambda p: (-(p.get("ads_live") or 0), -(p.get("reviews") or 0))))
    skipped = "".join(f"<li><b>{e(r['page'])}</b>: {e(r.get('verdict') or r['judge'].get('why'))}</li>" for r in ranked.get("skipped", []))
    page = f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Competitor ad scout</title><style>{CSS}</style></head><body><main>
<h1>Ads to reimplement: {e(c.get('niche') or prof.get('service'))}</h1>
<div class="sub">For {e(c['brand'])} · goal: {e(c.get('objective', '-'))} · {e(s.get('time'))}</div>
<div class="stats">
<div class="stat"><b>{s.get('ads_found', 0)}</b>ads scanned ({e(', '.join(s.get('markets', [])))})</div>
<div class="stat"><b>{s.get('relevant', 0)}</b>relevant ads from {s.get('advertisers', 0)} advertisers</div>
<div class="stat"><b>{s.get('watched', 0)}</b>watched by Claude</div><div class="stat"><b>{len(ranked['remake'])}</b>worth remaking</div>
<div class="stat"><b>{len(ranked['steal_hook'])}</b>hooks to steal</div>
<div class="stat"><b>{len(ranked.get('steal_look', []))}</b>looks to copy</div>
{f'<div class="stat"><b>{len(adv)} of {len(places)}</b>local businesses advertise</div>' if places else ''}</div>
<h2>Remake these</h2>{''.join(card(r, 'remake') for r in ranked['remake']) or '<p class="sub">None passed. Nothing is padded in.</p>'}
<h2>Steal the hook from these</h2>{''.join(card(r, 'steal') for r in ranked['steal_hook']) or '<p class="sub">None.</p>'}
<h2>Steal the look from these</h2>{''.join(card(r, 'look') for r in ranked.get('steal_look', [])) or '<p class="sub">None.</p>'}
{f'<h2>Local businesses in {e(c.get("city"))}</h2><div class="tablewrap"><table><tr><th>Business</th><th>Category</th><th>Google rating</th><th>Facebook</th><th>Running ads now</th></tr>{rows}</table></div>' if places else ''}
<details><summary>Watched and skipped ({len(ranked.get('skipped', []))})</summary><ul>{skipped}</ul></details>
<details><summary>What counted as a match</summary><p><b>Service:</b> {e(prof.get('service'))}</p>
<p><b>Counts:</b> {e('; '.join(prof.get('in', [])))}</p><p><b>Doesn't count:</b> {e('; '.join(prof.get('out', [])))}</p>
<p><b>The ad you want to make:</b> {e(JG.wanted_text(c))}</p><p><b>Keywords searched:</b> {e(', '.join(prof.get('keywords', [])))}</p></details>
</main></body></html>"""
    out = work / "report.html"
    out.write_text(page, encoding="utf-8")
    return out
