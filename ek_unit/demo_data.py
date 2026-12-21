"""Fill a database with simulated requests so the dashboard is not empty in a demo.

Usage: python demo_data.py DATABASE   (stop the server first)
Every request runs through the real engine with scripted people, and is labelled Simulation. Nobody is called.
None of them uses O positive donors, so a live O positive request still finds all of its own."""
import sys, time
from datetime import datetime, timedelta
import hospitals, simulate, stock
from engine import HOUR_12, Engine, IST, spoken, NAMES
from simulate import iso, play

DONORS = [  # name, area, group, sex, age, weight, times asked, times came
 ("Divya", "Indiranagar", "A+", "F", 28, 59, 5, 5), ("Harish", "Domlur", "A+", "M", 37, 78, 4, 3), ("Sneha", "Koramangala", "B+", "F", 30, 62, 6, 6), ("Vikram", "HSR Layout", "AB+", "M", 34, 81, 3, 3),
 ("Pooja", "Jayanagar", "AB+", "F", 26, 57, 4, 3), ("Aditya", "Whitefield", "B+", "M", 41, 74, 2, 1), ("Neha", "Indiranagar", "A-", "F", 32, 60, 3, 3)]
WORD = {"A": "apple", "B": "ball", "AB": "apple and ball", "O": "orange"}

class Clock:
    def __init__(s, t): s.t = t
    def __call__(s): return s.t

def build(path):
    now = time.time(); today = datetime.fromtimestamp(now, IST).replace(hour=0, minute=0, second=0, microsecond=0)
    at = lambda day, h, m=0: (today + timedelta(days=day, hours=h, minutes=m)).timestamp()
    clock, plans = Clock(now), {}; found = {c: stock.search(c, now) for c in ("SDP", "RDP")}

    def dial(e, k, brief):
        e.set("calls", k["id"], status="active"); p = plans[k["case_id"]]
        def wait(): clock.t += 5
        if k["role"] == "centre" and k["purpose"] == "stock": k = {**k, "script": p["centres"][k["person_name"][-1]]}
        if k["role"] == "intake": return intake(e, k, p, wait)
        if k["script"] == "times": return times(e, k, p, wait)
        play(e, k, wait)

    def talk(e, k, wait):
        lines = [f"assistant: {simulate.opening(e, k)}"]
        def user(t): lines.append("user: " + t); wait()
        def use(tool, **a):
            r = e.tool(tool, {"call_ref": k["ref"], **a}); wait(); s = simulate.spoken_line(e, k, tool, r)
            if s: lines.append("assistant: " + s)
            return r
        return lines, user, use

    def intake(e, k, p, wait):
        lines, user, use = talk(e, k, wait); g = spoken(p["group"])
        base = dict(blood_group=g, component=p["component"], units=1, needed_by=iso(p["by"]), contact_name=k["person_name"], has_doctor_request="yes")
        user(f"We need one unit of {g} {NAMES[p['component']]}, by {datetime.fromtimestamp(p['by'], IST).strftime(f'%A {HOUR_12} %p')}. The patient is at {p['hospital']}, {p['area']}."); use("save_request", **base)
        r = use("find_hospital", name=p["hospital"], area=p["area"])
        if not r["ok"]: raise SystemExit(f"{p['hospital']} is not in the directory")
        user("Yes, that one."); use("choose_hospital", hospital_id=r["hospitals"][0]["hospital_id"])
        use("save_request", **base); user(f"Yes, {g}, as in {WORD[p['group'][:-1]]}. Everything is right."); use("confirm_request", blood_group_word=WORD[p["group"][:-1]])
        e.end_call(k["id"], "completed", "\n".join(lines))

    def times(e, k, p, wait):
        lines, user, use = talk(e, k, wait)
        user("Sorry, nothing in that group right now."); use("record_stock", units_available=0, they_said=lines[-1][6:])
        user("A donor can come " + " or ".join(datetime.fromtimestamp(t, IST).strftime(f"%A at {HOUR_12}:%M %p") for t in p["slots"]) + "."); use("offer_slots", they_said=lines[-1][6:], times=", ".join(map(iso, p["slots"])))
        e.end_call(k["id"], "completed", "\n".join(lines))

    e = Engine(path, "demo", clock=clock, dialer=dial, stock_search=lambda c, n: found[c], directory=hospitals.Directory())
    if e.q("SELECT 1 FROM calls WHERE status IN ('queued','dialing','active')"): raise SystemExit("A call is still open in this database.")
    # The main demo donors start fresh again: their histories are made up, and an earlier demo may have used them.
    e.x("UPDATE people SET eligible_from=NULL, eligible_note=NULL, never=0, last_whole=CASE WHEN name LIKE 'Nikhil%' THEN last_whole WHEN name LIKE 'Meera%' THEN ? END, last_platelets=CASE WHEN name LIKE 'Kabir%' THEN last_platelets END WHERE kind='donor' AND blood_group='O+'", now - 200 * 86400)
    for i, (name, area, *rest) in enumerate(DONORS):
        if not e.one("SELECT 1 FROM people WHERE name=?", name + " (demo)"):
            e.x("INSERT INTO people(kind,name,phone,script,area,rank,blood_group,sex,age,weight,asked,came) VALUES('donor',?,?,'ok',?,50,?,?,?,?,?,?)", name + " (demo)", f"sim-d{i}", area, *rest)

    def run(until):
        """Tick until every open request is quiet, then jump ahead."""
        for _ in range(60): e.tick(); clock.t += 4
        clock.t = max(clock.t, until)
    def opened(when, name, group, component, hospital, area, by, centres, slots=()):
        run(when); cid = e.new_case(name, "sim-family", mode="sim")
        plans[cid] = dict(group=group, component=component, hospital=hospital, area=area, by=by, centres=centres, slots=slots); return cid
    def staff(cid, when, *steps):
        run(when); b = e.one("SELECT * FROM bookings WHERE case_id=? AND state NOT IN ('cancelled','no_show','turned_away')", cid)
        for s in steps:
            r = e.centre_report(b["id"], s, "simulated centre staff", b["code"]); clock.t += 240
            if not r["ok"]: raise SystemExit(f"{s}: {r['say']}")
    NO, HOLD, TIMES = "none", "hold", "times"; clock.t = at(-1, 9)
    a = opened(at(-1, 9, 20), "Ananya", "A+", "SDP", "Manipal Hospital", "Old Airport Road", at(0, 18), {"A": NO, "B": TIMES}, [at(-1, 12, 30), at(-1, 15, 30)])
    staff(a, at(-1, 12, 25), "arrived", "accepted"); staff(a, at(-1, 14, 10), "donated")
    f = opened(at(-1, 16, 5), "Farhan", "A-", "SDP", "Aster CMI", "Hebbal", at(1, 12), {"A": NO, "B": TIMES}, [at(0, 9, 30)])
    run(at(-1, 18)); e.close(e.one("SELECT * FROM cases WHERE id=?", f), "cancelled", "the hospital found a unit in its own stock")
    staff(a, at(0, 8, 10), "unit_ready"); staff(a, at(0, 9, 15), "issued")
    i = opened(at(0, 9, 40), "Imran", "O-", "RDP", "Fortis Hospital", "Bannerghatta Road", at(0, 20), {"A": HOLD, "B": NO})
    run(at(0, 11, 5)); h = e.one("SELECT * FROM centre_replies WHERE case_id=? AND hold_state='held'", i); e.issue_hold(i, h["centre_id"], "simulated centre staff")
    j = opened(at(0, 10, 10), "Joseph", "AB+", "SDP", "St. John's", "Koramangala", at(2, 18), {"A": NO, "B": TIMES}, [at(0, 12, 30), at(0, 13, 30)])
    d = opened(at(0, 11, 30), "Deepa", "B+", "SDP", "Apollo Hospital", "Bannerghatta Road", at(2, 20), {"A": TIMES, "B": NO}, [at(1, 9, 30), at(1, 12, 30)])
    staff(j, at(0, 12, 35), "arrived", "accepted"); l = opened(at(0, 12, 50), "Lakshmi", "B-", "SDP", "Narayana", "Bommasandra", at(1, 20), {"A": NO, "B": HOLD})
    staff(j, at(0, 14, 5), "donated")
    run(clock.t)
    if clock.t > now: raise SystemExit("It is too early in the day for this story: run it after 2:20 PM.")
    return e

if __name__ == "__main__":
    if len(sys.argv) != 2: raise SystemExit(__doc__)
    for c in build(sys.argv[1]).q("SELECT code, mode, contact_name, blood_group, component, hospital, state, outcome, attention FROM cases"): print(" | ".join(str(v) for v in c.values()))
