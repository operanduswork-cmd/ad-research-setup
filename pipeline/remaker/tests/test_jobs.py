"""The auto-approve gate (pure function; no database)."""
from remaker.jobs import gate


def test_under_limit_goes():
    assert gate(1.20, 2.0, 3.81, approved=False)[0] == "go"


def test_over_limit_asks_for_approval():
    d, why = gate(2.50, 2.0, 3.81, approved=False)
    assert d == "approve" and "$2.50" in why


def test_approval_lets_it_through_but_never_past_the_spend_cap():
    assert gate(2.50, 2.0, 3.81, approved=True)[0] == "go"
    assert gate(4.00, 2.0, 3.81, approved=True)[0] == "stop"
    assert gate(4.00, 10.0, 3.81, approved=False)[0] == "stop"


def test_free_jobs_always_go():
    assert gate(0.0, 0.0, 0.0, approved=False)[0] == "go"
