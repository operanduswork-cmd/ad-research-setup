"""Offline test for rewrite.rules(). Run: python -m remaker.tests.test_rewrite_rules"""
from remaker.rewrite import rules

LINES = [{"i": 0, "start": 0.0, "end": 4.0, "text": "If you own a business and are looking for a reliable office cleaner,", "max_words": 12},
         {"i": 1, "start": 4.0, "end": 7.0, "text": "trust the local company that has been featured on national media,", "max_words": 9}]
CUES = [{"id": "text_001", "t0": 0, "t1": 1, "kind": "label", "text": "WE HIRE/THE BEST!", "max_chars": 24}]
BRIEF = {"country": "UK", "proof": ["DEMO DATA: the same cleaner visits every time"], "offer": "DEMO DATA: free first clean"}
BANNED = ["Corporate Clean", "we don't cut corners, we clean them"]
SRC = " ".join(l["text"] for l in LINES) + " WE HIRE/THE BEST!"


def v(lines, cues):
    return rules({"lines": lines, "cues": cues}, LINES, CUES, BRIEF, BANNED, SRC)


def test():
    good = v([{"text": "Running an office? Want it spotless every morning?", "claim": None},
              {"text": "NEEDS FROM OWNER: press mentions or a review count", "claim": None}],
             [{"id": "text_001", "text": "SAME CLEANER/EVERY VISIT", "claim": 0}])
    assert good == [], good

    cases = {
        "words, max": [{"text": "one two three four five six seven eight nine ten eleven twelve thirteen", "claim": None}, {"text": "ok then", "claim": None}],
        "copies 5+": [{"text": "are looking for a reliable office deal", "claim": None}, {"text": "ok then", "claim": None}],
        "brand": [{"text": "Call CorporateClean now", "claim": None}, {"text": "ok then", "claim": None}],
        "cites no fact": [{"text": "Rated best in Leeds", "claim": None}, {"text": "ok then", "claim": None}],
        "UK spelling": [{"text": "Your favorite tidy office", "claim": None}, {"text": "ok then", "claim": None}],
        "currency": [{"text": "Only $20 an hour", "claim": 1}, {"text": "ok then", "claim": None}],
        "need exactly": [{"text": "just one line", "claim": None}],
        "not in the facts": [{"text": "Same cleaner every visit", "claim": 7}, {"text": "ok then", "claim": None}],
    }
    for want, lines in cases.items():
        got = v(lines, [{"id": "text_001", "skip": True, "reason": "test"}])
        assert any(want in x for x in got), (want, got)
    assert any("missing" in x for x in v([{"text": "a", "claim": None}, {"text": "b", "claim": None}], []))
    assert any("without a reason" in x for x in v([{"text": "a", "claim": None}, {"text": "b", "claim": None}], [{"id": "text_001", "skip": True}]))
    print("rewrite rules: all", len(cases) + 3, "cases pass")


if __name__ == "__main__":
    test()
