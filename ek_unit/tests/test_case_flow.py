"""How one case moves from step to step."""
from helpers import *

def test_full_rehearsal():
    e = make(["tattoo", "dropout", "ok"], ["none", "slots"]); case(e, auto_centre=True)
    for _ in range(60): e.tick(); simulate.auto_staff(e); e.now.t += 10
    assert (get(e)["state"], get(e)["outcome"]) == ("closed", "fulfilled")
    assert donors(e) == ["ineligible", "dropped", "donated"]
def test_hold_skips_donors():
    e = make(centres=["hold"]); case(e); run(e)
    assert get(e)["state"] == "unit_ready" and not donors(e)
    e.issue_hold(1, 1, "t"); run(e, 2); assert get(e)["outcome"] == "fulfilled"
def test_expired_hold_restarts_search():
    e = make(centres=["hold", "slots"])
    # Start at 17:30 IST so the next morning’s slots outlast the eight-hour hold.
    e.now.t = 1798804800
    case(e); run(e); e.now.t += 9 * 3600; run(e)
    assert get(e)["state"] == "booked"
def test_one_booking_for_one_unit_and_backup():
    e = make(["ok", "ok"]); case(e); run(e, 6)
    assert sorted(donors(e)) == ["booked", "standby"]
def test_database_blocks_double_booking():
    e = make(["ok", "ok"]); case(e); run(e, 6); b = e.one("SELECT * FROM bookings")
    with pytest.raises(Exception, match="UNIQUE"): e.x("INSERT INTO bookings(case_id,donor_id,slot_id,code,state) VALUES(1,99,?,'1','booked')", b["slot_id"])
def test_no_answer_retries_once_then_next():
    e = make(["noanswer", "ok"], max_calls=1); case(e); run(e)
    assert donors(e) == ["unreachable", "booked"]
    assert len(e.q("SELECT * FROM calls WHERE role='donor' AND person_id=2")) == 2
def test_nobody_left_asks_human_and_stops():
    e = make(["declines"]); case(e); run(e); assert get(e)["blocked"] and "No more matching donors" in get(e)["attention"]
    n = len(e.q("SELECT * FROM calls WHERE role='donor'")); run(e); assert len(e.q("SELECT * FROM calls WHERE role='donor'")) == n
def test_deadline_expires():
    e = make(); case(e); run(e, 6); e.now.t += 40 * 3600; run(e, 2); assert get(e)["outcome"] == "expired"
def test_donor_word_never_closes():
    e, b = booked(); run(e, 20); assert get(e)["state"] == "booked"
    assert e.centre_update("0000", "donated", "x")["ok"] is False
def test_centre_steps_and_duplicates():
    e, b = booked(); run(e, 5)
    assert e.centre_update(b["code"], "arrived", "s")["ok"] and e.centre_update(b["code"], "arrived", "s")["ok"]
    assert e.centre_update(b["code"], "donated", "s")["ok"] and not e.centre_update(b["code"], "no_show", "s")["ok"]
    run(e, 2); assert get(e)["state"] == "testing"
    assert e.one("SELECT came FROM people WHERE kind='donor'")["came"] == 1
def test_failed_unit_finds_another():
    e = make(["ok", "ok"]); case(e); run(e, 6); b = e.one("SELECT * FROM bookings"); e.centre_update(b["code"], "donated", "s"); e.centre_update(b["code"], "unit_failed", "s"); run(e, 5)
    assert len(e.q("SELECT * FROM bookings WHERE state IN ('booked','confirmed')")) == 1
def test_intake_refuses_incomplete_and_corrects_after_confirm():
    e = silent(); case(e); run(e, 1); r = ref(e, "intake")
    assert not e.tool("confirm_request", {"call_ref": r})["ok"]
    assert not e.tool("save_request", {"call_ref": r, **REQ, "blood_group": "O", "needed_by": soon(e)})["ok"]
    e.tool("save_request", {"call_ref": r, **REQ, "needed_by": soon(e)}); e.tool("choose_hospital", {"call_ref": r, "hospital_id": 1}); assert e.tool("confirm_request", {"call_ref": r, "blood_group_word": "orange"})["ok"]
    e.tool("save_request", {"call_ref": r, **REQ, "blood_group": "B negative", "needed_by": soon(e)})
    assert not get(e)["confirmed"] and get(e)["blood_group"] == "B-"
def test_hospital_lookup_and_unlisted():
    e = silent(); case(e); run(e, 1); r = {"call_ref": ref(e, "intake")}; t = lambda n, **a: e.tool(n, {**r, **a})
    t("save_request", **REQ, needed_by=soon(e)); assert not t("confirm_request")["ok"]
    assert "Sakra World Hospital" in t("find_hospital", name="Sakara hospital", area="Belandur")["say"]
    assert t("find_hospital", name="unknown", area="Bellandur")["hospitals"]
    assert not t("choose_hospital", hospital_id=99)["ok"] and not t("save_unlisted_hospital", name="hospital", area="Bellandur")["ok"]
    assert t("save_unlisted_hospital", name="Tiny Care", area="Bellandur")["ok"] and "Tiny Care" in get(e)["attention"]
    assert t("choose_hospital", hospital_id=1)["ok"] and get(e)["hospital_check"] == "found" and t("confirm_request", blood_group_word="orange")["ok"]
def test_tools_locked_to_call_and_role():
    e = silent(); case(e); run(e, 1); r = ref(e, "intake")
    assert not e.tool("book_slot", {"call_ref": r, "slot_id": 1})["ok"] and not e.tool("confirm_request", {"call_ref": "bad"})["ok"]
    e.end_call(1, "completed"); assert not e.tool("confirm_request", {"call_ref": r})["ok"]
def test_no_booking_before_eligibility_and_dropped_call_resumes():
    e = silent(); to_donor(e); r = ref(e, "donor")
    assert not e.tool("book_slot", {"call_ref": r, "slot_id": 1})["ok"]
    assert screen(e, r)["eligible"]
    e.end_call(3, "completed"); run(e, 3); k = e.one("SELECT * FROM calls WHERE id=4")
    assert "already passed" in k["brief"]
def test_donor_brief_hides_family():
    e = silent(); to_donor(e); b = e.one("SELECT brief FROM calls WHERE role='donor'")["brief"]; assert "sim-0" not in b and "Asha" not in b
def test_do_not_call_is_permanent():
    e = silent(); to_donor(e); e.tool("do_not_call", {"call_ref": ref(e, "donor"), "reason": "asked"}); assert e.one("SELECT dnc FROM people WHERE kind='donor'")["dnc"] == 1
def test_stock_failure_still_calls_centres():
    def bad(c, n): raise OSError("down")
    e = make(search=bad); case(e); run(e); assert get(e)["state"] == "booked" and get(e)["stock_source"] == "unavailable"
def test_cancel_tells_donor_and_family():
    e, b = booked(); c = get(e)
    with e.tx(): e.close(c, "cancelled", "t")
    run(e, 3); done = {k["purpose"]: k["outcome"] for k in e.q("SELECT * FROM calls")}
    assert done["no longer needed"] == "told not to travel" and done["search ended"] == "family informed"
def test_no_expiry_while_unit_is_tested():
    e, b = booked(); e.centre_update(b["code"], "donated", "s"); e.now.t += 40 * 3600; run(e, 2)
    assert get(e)["state"] != "closed" and "deadline passed" in get(e)["attention"]
def test_queued_call_dropped_after_opt_out():
    e = make(["ok"]); case(e); run(e, 2); e.x("UPDATE people SET dnc=0"); e.max_calls = 0; run(e, 3)
    k = e.queue_call(get(e), "donor", "ask to donate", 1, e.one("SELECT * FROM people WHERE kind='donor'")); e.x("UPDATE people SET dnc=1 WHERE kind='donor'"); e.max_calls = 2; e.start_calls()
    assert e.one("SELECT status FROM calls WHERE id=?", k)["status"] == "cancelled"
def test_blocked_case_tries_again_and_finds_new_stock():
    e = make(["declines"], ["none"]); case(e); run(e, 8); assert get(e)["blocked"] and "Trying everything again" in get(e)["attention"]
    e.x("UPDATE people SET script='hold' WHERE kind='centre'"); e.now.t += 700; run(e, 8); assert get(e)["state"] == "unit_ready" and get(e)["round"] == 2
def test_no_donor_calls_at_night_unless_urgent():
    from datetime import datetime
    for hours, calls in ((40, 0), (9, 1)):
        e = silent(); e.pace = {**e.pace, "quiet": True}; e.now.t = datetime.now(simulate.IST).replace(hour=23, minute=0).timestamp()
        case(e); run(e, 1); r = {"call_ref": ref(e, "intake")}; e.tool("save_request", {**r, **REQ, "needed_by": soon(e, hours)}); e.tool("choose_hospital", {**r, "hospital_id": 1}); e.tool("confirm_request", {**r, "blood_group_word": "orange"}); e.end_call(1, "completed"); run(e, 3)
        r = {"call_ref": ref(e, "centre")}; e.tool("record_stock", {"they_said": W, **r, "units_available": 0}); e.tool("offer_slots", {"they_said": W, **r, "times": soon(e, 8)}); e.end_call(2, "completed"); run(e, 3)
        assert len(e.q("SELECT * FROM calls WHERE role='donor'")) == calls
