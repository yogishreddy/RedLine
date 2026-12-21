"""Scripted people for free testing. They use the same tools, through the same checks, as the real voice agents."""
import threading, time
from engine import HOUR_12, ACTIVE, IST, NAMES, spoken
from datetime import datetime, timedelta

iso = lambda t: datetime.fromtimestamp(t, IST).strftime("%Y-%m-%d %H:%M")
FIT = dict(age=29, weight_kg=68, days_since_whole_blood=9999, days_since_platelets=9999, unwell_now=False, days_since_painkiller=9999, days_since_antibiotic=9999,
           months_since_tattoo_or_piercing=9999, months_since_surgery_or_tooth_removal=9999, major_surgery=False, recent_infection="none", months_since_infection=9999)

def screen(use, **over):
    """The donor's health answers, as one check. `use` calls one tool."""
    return use("check_eligibility", they_said="O positive, 29, 68 kilos, and no to the rest.", **{"blood_group": "not sure", **FIT, **over})

def evening(t):
    """A deadline a real family would give: eight that evening."""
    return datetime.fromtimestamp(t, IST).replace(hour=20, minute=0).timestamp()
def opening(e, k):
    """What the agent says first. Scripted calls are read on screen, so they should sound like a real one."""
    c = e.one("SELECT * FROM cases WHERE id=?", k["case_id"]); who = k["person_name"].replace(" (demo)", "")
    if k["role"] == "intake": return "Hi, it's Asha, an AI assistant from RedLine. I heard you need platelets for someone. What did the hospital ask for?"
    if k["role"] == "followup_family": return f"Hi {who}, it's Asha from RedLine. I have an update for you."
    if k["role"] == "followup_donor": return f"Hi {who}, it's Asha from RedLine. " + ("You are no longer needed this time, so please don't travel. Thank you so much." if "no longer" in k["purpose"] else "Are you still able to come and donate?")
    if k["role"] == "donor": return f"Hi {who}, it's Asha, an AI assistant from RedLine. Someone in hospital needs {spoken(c['blood_group'])} platelets. Could you help? If so, what's your blood group, and how have you been lately?"
    if k["purpose"] == "stock": return f"Hi, it's Asha, an AI assistant from RedLine. Do you have {c['units']} unit{'s' if c['units'] > 1 else ''} of {spoken(c['blood_group'])} {NAMES.get(c['component'], 'platelets')}? If not, when could a donor come in?"
    d = e.one("SELECT p.name FROM bookings b JOIN people p ON p.id=b.donor_id WHERE b.id=?", k["booking_id"])
    return f"Hi, it's Asha from RedLine. How did it go with your donor {d['name'].split()[0]}?"
def spoken_line(e, k, tool, r):
    """The agent's line after a tool answers. Empty when it would say nothing yet."""
    c = e.one("SELECT * FROM cases WHERE id=?", k["case_id"])
    if tool == "save_request": return "" if r.get("still_needed") else f"So that's {c['units']} unit{'s' if c['units'] > 1 else ''} of {spoken(c['blood_group'])} {NAMES[c['component']]} at {c['hospital']}, by {e.say_when(c['needed_by'])}. Is that right, and is it O as in orange?"
    if tool == "find_hospital": return f"{r['hospitals'][0]['name']}, is that the one?" if r["ok"] else "Could you say the full name again?"
    if tool in ("choose_hospital", "save_unlisted_hospital"): return "Got it. Does the form say SDP or RDP?"
    if tool == "confirm_request": return "Thank you. We'll check blood centres first, then donors, and call you when something is confirmed."
    if tool == "record_stock": return "" if r["ok"] else r["say"]
    if tool == "record_hold": return "Thank you. I'll let the family know."
    if tool == "offer_slots": return "Great, I've noted those times. Thank you."
    if tool == "check_eligibility": return "You're good to go. The centre will do the final check." if r.get("eligible") else f"Thank you for offering. You can't donate this time: {r.get('reason') or 'some answers are missing'}."
    if tool == "get_free_slots": return "Could you do " + " or ".join(s["time"] for s in r["slots"][:2]) + "?" if r["ok"] else "No times are free right now. We'll call you if one opens."
    if tool == "book_slot" and r["ok"]: return f"You're booked. Your PIN is {' '.join(r['code'])}. Give it to the staff after you've donated."
    if tool == "book_slot": return "Someone just took that place, so we'll keep you as our backup. Thank you."
    if tool == "get_case_status": return e.family_status(c, k["purpose"])
    if tool == "update_donor_status": return "Thank you, I've noted that." if r["ok"] else r["say"]
    return {"decline": "No problem at all. Thank you.", "cancel_booking": "That's all right. Thank you for telling us.", "confirm_coming": "Lovely, see you there.", "acknowledge_update": "Take care. Bye."}.get(tool, r["say"])

def play(e, k, pause):
    lines = []
    def say(who, text): lines.append(f"{who}: {text}"); pause()
    def use(tool_name, **a):
        r = e.tool(tool_name, {"call_ref": k["ref"], **a}); pause(); said = spoken_line(e, k, tool_name, r); said and lines.append(f"assistant: {said}"); return r
    script, role = k["script"] or "ok", k["role"]
    pause()
    if script == "noanswer": return e.end_call(k["id"], "no-answer")
    say("assistant", opening(e, k))
    if role == "intake":
        base = dict(blood_group="O positive", component="unknown", units=1, needed_by=iso(evening(e.now() + 24 * 3600)), contact_name="Ravi" if k["person_name"] == "Family" else k["person_name"], has_doctor_request="yes")
        say("user", "We need O positive platelets, one unit, by tomorrow night. She is at Sakra, in Bellandur."); use("save_request", **base)
        r = use("find_hospital", name="Sakra", area="Bellandur")
        if r["ok"]: say("user", "Yes, that one."); use("choose_hospital", hospital_id=r["hospitals"][0]["hospital_id"])
        else: use("save_unlisted_hospital", name="Sakra", area="Bellandur")
        say("user", "The nurse says the form has SDP written on it."); use("save_request", **{**base, "component": "SDP"})
        say("user", "O as in orange. Yes, everything is correct."); use("confirm_request", blood_group_word="orange")
    elif role == "centre" and k["purpose"] == "stock":
        c = e.one("SELECT * FROM cases WHERE id=?", k["case_id"])
        if script == "hold":
            say("user", "Yes, we have two units."); use("record_stock", units_available=2, they_said="Yes, we have two units.")
            say("user", "They can collect it in an hour. We can keep one until tonight."); use("record_hold", they_said="We can keep one until tonight.", units=1, collect_from=iso(e.now() + 3600), hold_until=iso(e.now() + 8 * 3600))
        else:
            say("user", "Sorry, nothing in that group right now."); use("record_stock", units_available=0, they_said="Sorry, nothing in that group right now.")
            if script == "slots":
                first = datetime.fromtimestamp(e.now() + 2 * 3600, IST)
                times = []
                while len(times) < 3 and first.timestamp() < c["needed_by"]:
                    first = first.replace(minute=0, second=0, microsecond=0) + timedelta(hours=1)
                    if 10 <= first.hour < 17 and first.timestamp() < c["needed_by"]: times.append(first.timestamp())
                say("user", "A donor can come at " + ", ".join(datetime.fromtimestamp(t, IST).strftime(f"%A {HOUR_12} %p") for t in times) + "."); use("offer_slots", they_said=lines[-1][6:], times=", ".join(map(iso, times)))
    elif role == "centre":
        b = e.one("SELECT * FROM bookings WHERE id=?", k["booking_id"]); s = "unit_ready" if b["state"] == "donated" else "donated"
        say("user", f"That donor's status is: {s.replace('_', ' ')}."); use("update_donor_status", pin=b["code"], status=s, they_said=lines[-1][6:])
    elif role == "donor":
        if script == "declines": say("user", "I am travelling, sorry."); use("decline", reason="travelling")
        else:
            cd = e.one("SELECT checked FROM case_donors WHERE case_id=? AND donor_id=?", k["case_id"], k["person_id"])
            if not cd["checked"] or e.stale({"id": k["case_id"]}, k):
                tattoo = script == "tattoo"
                say("user", f"Yes, happy to. I'm {spoken(e.person(k['person_id'])['blood_group'])}, 29, 68 kilos. " + ("I got a tattoo three months ago." if tattoo else "No illness, medicines, tattoos or surgery."))
                if not screen(use, months_since_tattoo_or_piercing=3 if tattoo else 9999)["eligible"]: return e.end_call(k["id"], "completed", "\n".join(lines))
            r = use("get_free_slots")
            if r["ok"]: say("user", "The first one works."); use("book_slot", slot_id=r["slots"][0]["slot_id"])
    elif role == "followup_donor":
        if "no longer" in k["purpose"]: say("user", "Okay, thanks for telling me."); use("acknowledge_update")
        elif script == "dropout": say("user", "Something came up at work, I cannot come."); use("cancel_booking", reason="work")
        else: say("user", "Yes, I am coming."); use("confirm_coming")
    elif role == "followup_family":
        use("get_case_status"); say("user", "Understood, thank you."); use("acknowledge_update")
    e.end_call(k["id"], "completed", "\n".join(lines))

def dial(e, k, brief, delay=1.2):
    e.set("calls", k["id"], status="active")
    if delay: threading.Thread(target=play, args=(e, k, lambda: time.sleep(delay)), daemon=True).start()
    else: play(e, k, lambda: None)

def auto_staff(e, wait=5):
    """Stands in for centre staff when a simulated case asks for it."""
    for c in e.q("SELECT * FROM cases WHERE auto_centre=1 AND mode='sim' AND state!='closed'"):
        if e.live_calls(c["id"]): continue
        told = e.one("SELECT 1 FROM calls WHERE case_id=? AND role='followup_family' AND outcome IS NOT NULL", c["id"])
        for h in e.q("SELECT * FROM centre_replies WHERE case_id=? AND hold_state='held'", c["id"]):
            if told: e.issue_hold(c["id"], h["centre_id"], "simulated centre staff")
        step = {"confirmed": "arrived", "arrived": "accepted", "accepted": "donated", "donated": "unit_ready", "unit_ready": "issued"}
        for b in e.q("SELECT * FROM bookings WHERE case_id=?", c["id"]):
            if b["state"] in step and e.now() - b["updated"] >= wait and (b["state"] != "unit_ready" or told):
                e.centre_update(b["code"], step[b["state"]], "simulated centre staff")
