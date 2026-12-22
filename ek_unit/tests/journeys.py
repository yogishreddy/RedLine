"""Whole-journey stress test: thousands of cases with unpredictable people. Run: .venv/bin/python tests/journeys.py [count]
Each journey goes from the family's call to the end, while callers hang up, change their minds, answer wrongly, or do not turn up."""
import collections, multiprocessing, os, random, re, sys
sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]
import simulate, tools
from engine import CLOSED, NEXT, NOTICES, STAND_DOWN
from helpers import W, make

def person(rng):
    """A caller who does something sensible most of the time and something awkward otherwise."""
    def dial(e, k, brief):
        e.set("calls", k["id"], status="active"); ref = {"call_ref": k["ref"]}; use = lambda n, **a: e.tool(n, {**ref, **a})
        c = e.one("SELECT * FROM cases WHERE id=?", k["case_id"]); odd = rng.random(); later = lambda h: simulate.iso(e.now() + h * 3600)
        if odd < .12: return e.end_call(k["id"], rng.choice(["no-answer", "busy", "failed"]))
        if odd < .20:  # the agent misuses a random tool, or the line drops
            n = rng.choice(list(tools.TOOLS)); use(n, **{p: rng.choice(["", "unknown", "9999", -1, "yes", None, later(3)]) for p in tools.TOOLS[n][3]}); return e.end_call(k["id"], "completed")
        if odd < .215: use("do_not_call", reason="wrong_number"); return e.end_call(k["id"], "completed")
        if odd < .225: use("cancel_request", reason="not needed")
        if odd < .24: use("ask_human", reason="wants a person")
        r = k["role"]
        if r == "intake":
            use("save_request", blood_group="O+", component=rng.choice(["SDP", "SDP", "RDP"]), units=rng.choice([1, 1, 2, 3]), needed_by=later(rng.choice([5, 20, 40, 90])), contact_name="A", has_doctor_request=rng.choice(["yes"] * 6 + ["no"]))
            use("find_hospital", name=rng.choice(["Sakra", "Nowhere"]), area="Bellandur"); use("choose_hospital", hospital_id=1) if rng.random() < .9 else use("save_unlisted_hospital", name="Nowhere", area="Bellandur"); use("confirm_request", blood_group_word=rng.choice(["orange", "orange", "orange", "apple"]))
        elif r == "centre" and k["purpose"] == "stock":
            if rng.random() < .25: use("record_stock", they_said=W, units_available=rng.choice([1, 2])); use("record_hold", they_said=W, units=1, collect_from=rng.choice(["now", "now", later(2), "unknown"]), hold_until=later(rng.choice([1, 6, 30])))
            else:
                use("record_stock", they_said=W, units_available=0)
                if rng.random() < .8: use("offer_slots", they_said=W, times=", ".join(later(h) for h in rng.sample(range(2, 30), 3)))
        elif r == "centre":
            b = e.one("SELECT * FROM bookings WHERE id=?", k["booking_id"]); use("update_donor_status", they_said=W, pin=rng.choice([b["code"], b["code"], "unknown", "0000"]), status=rng.choice(["arrived", "no_show", "donated", "unit_ready", "unit_failed", "issued", "turned_away"]))
        elif r == "donor":
            x = rng.random()
            if x < .1: use("do_not_call", reason="asked")
            elif x < .25: use("decline", reason="busy")
            elif simulate.screen(use, months_since_tattoo_or_piercing=rng.choice([2, 9999, 9999, 9999])).get("eligible") and rng.random() < .9:
                s = use("get_free_slots").get("slots") or [{"slot_id": 1}]; use("book_slot", slot_id=rng.choice(s)["slot_id"])
        elif r == "followup_donor":
            x = rng.random()
            if k["purpose"] == STAND_DOWN: use("acknowledge_update")
            elif x < .2: use("cancel_booking", reason="work")
            elif x < .35: s = use("get_free_slots").get("slots") or [{"slot_id": 1}]; use("reschedule", slot_id=rng.choice(s)["slot_id"])
            elif x < .9: use("confirm_coming")
        elif rng.random() < .8: use("get_case_status"); use("acknowledge_update")
        e.end_call(k["id"], "completed", "user: " + (W if rng.random() < .95 else "hello"))
    return dial

def check(e, problems):
    for c in e.q("SELECT * FROM cases"):
        f = e.facts(c); bad = lambda t: problems.add(t)
        if f["active"] + f["held"] > c["units"]: bad("more bookings and holds than units needed")
        if c["state"] == "closed" and any(k["status"] == "queued" and k["purpose"] not in NOTICES for k in e.live_calls(c["id"])): bad("a call is still waiting after the case closed")
        if c["outcome"] == "fulfilled" and f["issued"] < c["units"]: bad("closed as fulfilled without enough issued units")
    if e.one("""SELECT 1 FROM calls k JOIN (SELECT person_id, min(ended) t FROM calls WHERE outcome='asked not to be called again' GROUP BY person_id) d
            ON d.person_id=k.person_id WHERE k.ended>d.t AND k.status!='cancelled'"""): bad("called someone who asked not to be called")
    if e.one("SELECT 1 FROM calls WHERE role!='centre' AND status!='cancelled' AND purpose NOT LIKE '%ready:%' GROUP BY case_id, person_id, role, purpose, booking_id HAVING count(*) > 6"): bad("the same person was called more than 6 times for one thing")

def snapshot(engine):
    """Allowlist simulation state. Never copy call text, contact details or PINs."""
    result = []
    for case in engine.q("SELECT * FROM cases ORDER BY id"):
        facts = engine.facts(case)
        result.append(dict(case=case["id"], state=case["state"], outcome=case["outcome"],
                           needs_review=bool(case["attention"]), units=case["units"],
                           held=facts["held"], issued=facts["issued"],
                           bookings=[b["state"] for b in sorted(facts["bookings"], key=lambda b: b["id"])]))
    return result


def journey(seed, *, trace=None, start=None):
    rng = random.Random(seed); random.seed(seed); problems = set()
    e = make(["x"] * rng.randint(0, 8), ["x"] * rng.randint(1, 3)); e.dialer = person(rng)
    if start is not None:
        e.now.t = start
    n = rng.choice([1, 1, 2]); [e.new_case("A", f"sim-{i}") for i in range(n)]
    try:
        for step in range(700):
            e.tick(); check(e, problems)
            if rng.random() < .3:  # centre staff use their page, sometimes late, sometimes wrongly
                for b in e.q("SELECT * FROM bookings WHERE state IN ('booked','confirmed','arrived','accepted','donated','unit_ready')"):
                    if rng.random() < .4: e.centre_update(b["code"], rng.choice(NEXT[b["state"]] if rng.random() < .9 else ["issued", "no_show"]), "staff")
                for h in e.q("SELECT * FROM centre_replies WHERE hold_state='held'"):
                    if rng.random() < .3: (e.release_hold if rng.random() < .2 else e.issue_hold)(h["case_id"], h["centre_id"], "staff")
            if trace is not None:
                cases = snapshot(e)
                if not trace or cases != trace[-1]["cases"]:
                    trace.append(dict(step=step, at=e.now(), cases=cases))
            e.now.t += rng.choice([5, 60, 600, 1800])
            if all(c["state"] == "closed" for c in e.q("SELECT state FROM cases")) and not e.live_calls(): break
        check(e, problems); ends = []
        for c in e.q("SELECT * FROM cases"):
            ends.append(c["outcome"] or ("waiting for a person" if c["attention"] else "STUCK"))
            if c["outcome"] in ("expired", "cancelled"):
                if c["confirmed"] and not e.one("SELECT 1 FROM calls WHERE case_id=? AND (purpose=? OR outcome='family stopped the request')", c["id"], CLOSED): problems.add("family never told the search ended")
                for b in e.q("SELECT b.* FROM bookings b JOIN people p ON p.id=b.donor_id WHERE case_id=? AND note LIKE 'case %' AND NOT dnc", c["id"]):
                    if not e.one("SELECT 1 FROM calls WHERE booking_id=? AND purpose=?", b["id"], STAND_DOWN): problems.add("booked donor never told to stay home")
                if e.one("SELECT 1 FROM bookings WHERE case_id=? AND state IN ('arrived','accepted','donated')", c["id"]) and c["outcome"] == "expired": problems.add("expired while a donation was in progress")
            ts = [x["ts"] for x in e.q("SELECT ts FROM events WHERE case_id=? ORDER BY ts", c["id"])]
            working = any(b["state"] in ("booked", "confirmed", "donated", "unit_ready") for b in e.facts(c)["bookings"]) or e.one("SELECT 1 FROM centre_replies WHERE case_id=? AND hold_state IN ('held','issued')", c["id"])
            if c["confirmed"] and not working and max((b - a for a, b in zip(ts, ts[1:])), default=0) > 36 * 3600: problems.add("silent for more than 36 hours with nothing arranged")
            if not c["outcome"] and not c["attention"]: problems.add(f"stuck in '{c['state']}' with nobody told")
    except Exception as x:
        import traceback; tb = traceback.extract_tb(x.__traceback__)[-1]; return seed, ["CRASH"], {f"crash {type(x).__name__}: {re.sub('[0-9]+', 'N', str(x))[:90]} ({tb.name}:{tb.lineno})"}
    return seed, ends, problems

if __name__ == "__main__":
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 2000
    with multiprocessing.Pool(max(1, multiprocessing.cpu_count() // 2)) as p: rs = p.map(journey, range(n), chunksize=20)
    print("Endings:", dict(collections.Counter(x for _, es, _ in rs for x in es).most_common()))
    found = collections.defaultdict(list)
    for s, _, ps in rs:
        for p in ps: found[p].append(s)
    for p, s in sorted(found.items(), key=lambda x: -len(x[1])): print(f"PROBLEM in {len(s)} journeys: {p}  e.g. seeds {s[:4]}")
    print("No problems found" if not found else ""); sys.exit(bool(found))
