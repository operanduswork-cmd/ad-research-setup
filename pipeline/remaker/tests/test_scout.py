"""Pure-function tests for the scout: hard filters, ranking rules, objective fit, wanted-ad fit, drafts folder key."""
from pathlib import Path

from remaker import discover as D
from remaker import judge as JG


def ad(i, page="P", **kw):
    a = {"ad_id": str(i), "collation_id": str(i), "page_id": page, "page": page, "video_url": "http://v", "template": False,
         "link": "https://example.co.uk", "days": 100, "variants": 1, "page_live_ads": 2, "local": False, "seconds": 30,
         "cta_type": "GET_QUOTE"}
    a.update(kw)
    return a


def w(**kw):
    j = {"relevance": 5, "hook": 4, "offer": 4, "cta": 4, "production": 4, "mute": 4, "honesty_risk": 1,
         "asset": "remake", "steal": "x", "why": "y"}
    j.update(kw)
    return j


def test_hard_filter_drops_templates_arbitrage_dupes_and_non_video():
    ads = [ad(1), ad(2, collation_id="1"), ad(3, video_url=None), ad(4, template=True),
           ad(5, link="https://sarb.path-2-career.com/article/x"), ad(6)]
    kept, dropped = JG.hard_filter(ads)
    assert [a["ad_id"] for a in kept] == ["1", "6"]
    assert set(dropped) == {"2", "3", "4", "5"}


def test_hard_filter_has_no_niche_blocklist():
    kept, _ = JG.hard_filter([ad(1, categories=["Education"]), ad(2, categories=["Magazine"])])
    assert len(kept) == 2  # niche judgement belongs to the profile + text judge, not code


def test_rank_gates_on_match_and_visual_relevance():
    ads = [ad(1, "A"), ad(2, "B"), ad(3, "C")]
    text = {"1": {"match": 3}, "2": {"match": 1}, "3": {"match": 3}}
    watch = {"1": w(), "2": w(), "3": w(relevance=2)}
    r = JG.rank(ads, text, watch)
    assert [x["ad_id"] for x in r["remake"]] == ["1"]
    assert {x["ad_id"] for x in r["skipped"]} == {"2", "3"}


def test_rank_never_pads_and_one_per_advertiser():
    ads = [ad(1, "A"), ad(2, "A", days=10)]
    text = {"1": {"match": 3}, "2": {"match": 3}}
    r = JG.rank(ads, text, {"1": w(), "2": w()})
    assert len(r["remake"]) == 1 and r["remake"][0]["ad_id"] == "1"
    assert r["steal_hook"] == []


def test_voiceover_ad_with_great_hook_goes_to_steal_hook_not_remake():
    ads = [ad(1, "A", seconds=48)]
    r = JG.rank(ads, {"1": {"match": 3}}, {"1": w(mute=1, hook=5)})
    assert r["remake"] == [] and [x["ad_id"] for x in r["steal_hook"]] == ["1"]


def test_long_or_fake_results_ads_are_not_remake():
    ads = [ad(1, "A", seconds=75), ad(2, "B")]
    r = JG.rank(ads, {"1": {"match": 3}, "2": {"match": 3}}, {"1": w(), "2": w(honesty_risk=5)})
    assert r["remake"] == []


def test_objective_fit():
    assert JG.objective_fit({"cta_type": "GET_QUOTE"}, "leads") == 1.0
    assert JG.objective_fit({"cta_type": "LEARN_MORE"}, "leads") == 0.5
    assert JG.objective_fit({"cta_type": "SHOP_NOW"}, "leads") == 0.0
    assert JG.objective_fit({"cta_type": "SHOP_NOW"}, "awareness") == 1.0


def test_low_fit_to_wanted_ad_is_not_remake():
    ads = [ad(1, "A"), ad(2, "B")]
    r = JG.rank(ads, {"1": {"match": 3}, "2": {"match": 3}}, {"1": w(fit=2), "2": w(fit=5)})
    assert [x["ad_id"] for x in r["remake"]] == ["2"]


def test_fit_weighs_most_in_score():
    a = ad(1)
    assert JG.score(a, w(fit=5)) > JG.score(a, w(fit=1, hook=5, production=5))


def test_polished_but_voiceover_ad_goes_to_steal_look():
    r = JG.rank([ad(1, "A")], {"1": {"match": 3}}, {"1": w(mute=1, hook=3, production=5, asset="steal_hook")})
    assert r["remake"] == [] and r["steal_hook"] == [] and [x["ad_id"] for x in r["steal_look"]] == ["1"]


def test_one_advertiser_across_all_lists_even_with_two_pages():
    ads = [ad(1, "Fiacon Cleaning"), ad(2, "Fiacon Cleaning", days=50)]
    ads[0]["page_id"], ads[1]["page_id"] = "P1", "P2"  # two pages, same business name
    r = JG.rank(ads, {"1": {"match": 3}, "2": {"match": 3}},
                {"1": w(mute=1, hook=5, asset="steal_hook"), "2": w(mute=1, hook=3, production=5, asset="steal_look")})
    listed = r["remake"] + r["steal_hook"] + r["steal_look"]
    assert len(listed) == 1


def test_shortlist_reserves_home_slots():
    abroad = [dict(ad(i, f"A{i}"), market="US") for i in range(30)]
    home = [dict(ad(100 + i, f"H{i}"), market="home") for i in range(3)]
    short = D.shortlist(abroad + home, 20, 8)  # abroad sorted first, as if it had more proof
    assert len(short) == 20 and sum(1 for a in short if a["market"] == "home") == 3


def test_drafts_folder_is_keyed_by_ad_not_rank():
    c = {"slug": "camp"}
    assert D.job_dir(c, {"ad_id": "111"}) != D.job_dir(c, {"ad_id": "222"})
    assert D.job_dir(c, {"ad_id": "111"}).name == "camp-111"
