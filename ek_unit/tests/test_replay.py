import random
import replay


def test_repeatable_and_minimal():
    before = random.getstate()
    result = replay.replay(12)
    assert result == replay.replay(12)
    assert random.getstate() == before
    assert result["transitions"] and not result["problems"]
    previous = None
    for entry in result["transitions"]:
        assert entry["cases"] != previous
        previous = entry["cases"]
        for case in previous:
            assert set(case) == {"case", "state", "outcome", "needs_review", "units",
                                 "held", "issued", "bookings"}
            if case["outcome"] == "fulfilled":
                assert case["issued"] >= case["units"]


def test_crash_details_are_not_exported(monkeypatch):
    monkeypatch.setattr(replay, "journey", lambda *a, **kw: (1, ["CRASH"], {"private detail"}))
    assert replay.replay(1)["problems"] == ["simulation crashed"]
