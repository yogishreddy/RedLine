"""Run: .venv/bin/python server.py [--public-url URL] [--allow-calls] [--pace real]"""
import argparse, json, os, re, secrets, threading, time, traceback
from urllib.parse import urlparse
import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
import bolna, simulate
import hospitals
from engine import Engine, NEXT, norm_group

HERE = os.path.dirname(os.path.abspath(__file__)); DATA = os.environ.get("EK_DATA") or os.path.join(HERE, "data"); os.makedirs(DATA, exist_ok=True)
SECRETS = os.path.join(DATA, "secrets.json")
if not os.path.exists(SECRETS):
    with open(os.open(SECRETS, os.O_WRONLY | os.O_CREAT, 0o600), "w") as f: json.dump({"tools": secrets.token_hex(24), "centre": secrets.token_urlsafe(12)}, f)
SEC = json.load(open(SECRETS))
ap = argparse.ArgumentParser(); ap.add_argument("--public-url"); ap.add_argument("--allow-calls", action="store_true")
ap.add_argument("--max-calls", type=int, default=2, help="calls at the same time; use 1 when one person plays several roles")
ap.add_argument("--call-limit", type=int, default=20, help="most real calls this run may place")
ap.add_argument("--pace", default="demo", choices=["demo", "real"]); ap.add_argument("--port", type=int, default=8787); ap.add_argument("--db", default=os.path.join(DATA, "ek.db"))
ARGS = ap.parse_args() if __name__ == "__main__" else ap.parse_args([])

HOSTED = os.getenv("REDLINE_HOSTED") == "1"
if HOSTED:
    import hosted
    ARGS.allow_calls = hosted.READY
    ARGS.call_limit = hosted.LIMIT
    ARGS.max_calls = 1

PLACED, NUMBER = 0, None
def dial(e, k, brief):
    if k["line"] == "sim": return simulate.dial(e, k, brief)
    if not ARGS.allow_calls: raise RuntimeError("real calls are switched off")
    global PLACED
    if PLACED >= ARGS.call_limit: raise RuntimeError(f"this run's limit of {ARGS.call_limit} real call(s) is used up")
    if HOSTED:
        if k["phone"] != hosted.PHONE: raise RuntimeError("Only TEST_PHONE is permitted")
        with hosted.LOCK:
            hosted.prepare(bolna.AGENT_FOR[k["role"]], SEC["tools"])
    PLACED += 1  # counted before dialling, so an unclear failure can never lead to an extra call
    bolna.dial(e, k, brief)

try: DIRECTORY = hospitals.Directory()
except FileNotFoundError: DIRECTORY = None; print("No hospital directory yet. Run: .venv/bin/python hospitals.py")
E = Engine(ARGS.db, ARGS.pace, dialer=dial, directory=DIRECTORY, max_calls=ARGS.max_calls)
DEMO = [  # kind, name, phone, script, area, km, rank, group, sex, age, weight, whole days ago, platelets days ago, asked, came
 ("centre", "Demo Centre A", "sim-1", "none", "Koramangala", 5, 1), ("centre", "Demo Centre B", "sim-2", "slots", "Indiranagar", 8, 2),
 ("donor", "Arjun (demo)", "sim-3", "tattoo", "HSR Layout", 3, None, "O+", "M", 27, 70, None, None, 4, 4),
 ("donor", "Meera (demo)", "sim-4", "dropout", "Bellandur", 2, None, "O+", "F", 31, 58, 200, None, 6, 6),
 ("donor", "Kabir (demo)", "sim-5", "ok", "Whitefield", 11, None, "O+", "M", 35, 76, None, 60, 6, 5),
 ("donor", "Sana (demo)", "sim-6", "ok", "Jayanagar", 9, None, "O+", "F", 24, 61, None, None, 2, 1),
 ("donor", "Dev (demo)", "sim-7", "noanswer", "Marathahalli", 4, None, "O+", "M", 40, 80, None, None, 4, 1),
 ("donor", "Nikhil (demo)", "sim-8", "ok", "BTM Layout", 6, None, "O+", "M", 33, 74, 10, None, 3, 3),
 ("donor", "Tara (demo)", "sim-9", "ok", "Hebbal", 14, None, "A+", "F", 29, 60, None, None, 3, 2),
 ("donor", "Rohan (demo)", "sim-10", "ok", "Domlur", 7, None, "B+", "M", 26, 66, None, None, 1, 1)]
def seed():
    if E.one("SELECT 1 FROM people"): return
    ago = lambda d: time.time() - d * 86400 if d else None
    for r in DEMO:
        r = list(r) + [None] * (15 - len(r))
        E.x("INSERT INTO people(kind,name,phone,script,area,km,rank,blood_group,sex,age,weight,last_whole,last_platelets,asked,came) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", *r[:11], ago(r[11]), ago(r[12]), r[13] or 0, r[14] or 0)
seed()
E.x("UPDATE calls SET status='active' WHERE line='sim' AND status='dialing'")
for k in E.q("SELECT id FROM calls WHERE line='sim' AND status='active'"): E.end_call(k["id"], "failed", summary="Server restarted during a simulated call")
for k in E.q("SELECT id FROM calls WHERE line='phone' AND status='dialing' AND execution_id IS NULL"): E.end_call(k["id"], "error", summary="Server restarted while dialling")

def loop():
    n = 0
    while True:
        for step in [E.tick, lambda: simulate.auto_staff(E)] + ([lambda: bolna.poll(E)] if n % 4 == 0 else []):
            try: step()
            except Exception: traceback.print_exc()
        n += 1; time.sleep(1)

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
LOCAL = {"localhost", "127.0.0.1"}
@app.middleware("http")
async def gate(req: Request, nxt):
    """Through the public tunnel only the tool hooks and the keyed centre page are reachable. The dashboard is local only."""
    path, host = req.url.path, (req.headers.get("host") or "").rsplit(":", 1)[0]
    tunnel = host not in LOCAL or "x-forwarded-for" in req.headers
    if HOSTED:
        denied = hosted.gate(req)
        if denied is not None: return denied
    elif tunnel and not re.match(r"^/(hook|centre|api/centre|inbound)/", path): return JSONResponse({"detail": "Not found"}, 404)
    origin = req.headers.get("origin")
    if req.method == "POST" and origin and urlparse(origin).netloc != req.headers.get("host"): return JSONResponse({"detail": "Wrong origin"}, 403)
    r = await nxt(req)
    if HOSTED:
        r.headers["cache-control"] = "no-store"
        r.headers["x-frame-options"] = "DENY"
        r.headers["referrer-policy"] = "no-referrer"
    elif path.startswith("/ui/"): r.headers["cache-control"] = "no-cache"  # a changed module must load at once
    return r

@app.post("/hook/{name}")
async def hook(name: str, req: Request):
    if not secrets.compare_digest(req.headers.get("x-ek-secret", ""), SEC["tools"]): raise HTTPException(403)
    import tools
    if name not in tools.TOOLS: raise HTTPException(404)
    try: args = await req.json()
    except ValueError: args = dict(await req.form())
    return E.tool(name, args if isinstance(args, dict) else {})

def page(name):
    read = lambda f: open(os.path.join(HERE, "static", f), encoding="utf8").read()
    return HTMLResponse(read(name).replace("/*STYLE*/", read("style.css")))
@app.get("/inbound/brief")
def inbound(req: Request, contact_number: str = "", execution_id: str = ""):
    """Bolna asks this before the agent speaks to someone who rang us."""
    if not secrets.compare_digest(req.headers.get("authorization", ""), "Bearer " + SEC["tools"]): raise HTTPException(403)
    if not ARGS.allow_calls: raise HTTPException(503, "Calls are switched off.")
    return E.answer(contact_number, execution_id or None)

@app.get("/")
def home(): return page("index.html")
app.mount("/ui", StaticFiles(directory=os.path.join(HERE, "static", "js")))  # local only: the gate above hides it from the tunnel

@app.get("/api/state")
def state(case: int | None = None):
    cases = E.q("SELECT * FROM cases ORDER BY id DESC")
    cid = case or (cases[0]["id"] if cases else None)
    out = {"now": time.time(), "pace": ARGS.pace, "calls_on": ARGS.allow_calls, "connected": bool(ARGS.public_url), "centre_key": SEC["centre"], "number": NUMBER, "public_url": ARGS.public_url, "cases": cases, "people": E.q("SELECT * FROM people ORDER BY kind,rank,id"), "case": None}
    if HOSTED:
        out.update(hosted=True, connected=hosted.READY, remaining=hosted.LIMIT - PLACED)
    c = next((c for c in cases if c["id"] == cid), None)
    if c:
        out.update(case=c, stock=E.q("SELECT * FROM stock WHERE case_id=? ORDER BY rank", cid),
            centres=E.q("SELECT r.*, p.name, p.area, p.line FROM centre_replies r JOIN people p ON p.id=r.centre_id WHERE case_id=?", cid),
            donors=E.q("SELECT d.*, p.name, p.area, p.line FROM case_donors d JOIN people p ON p.id=d.donor_id WHERE case_id=? ORDER BY d.rank, p.km", cid),
            slots=E.q("SELECT s.*, p.name centre FROM slots s JOIN people p ON p.id=s.centre_id WHERE case_id=? ORDER BY start", cid),
            bookings=E.q("SELECT b.*, p.name donor, s.start, q.name centre FROM bookings b JOIN people p ON p.id=b.donor_id JOIN slots s ON s.id=b.slot_id JOIN people q ON q.id=s.centre_id WHERE b.case_id=? ORDER BY b.id", cid),
            jobs=E.q("SELECT j.*, p.name donor FROM jobs j JOIN bookings b ON b.id=j.booking_id JOIN people p ON p.id=b.donor_id WHERE j.case_id=? ORDER BY due", cid),
            notes=E.q("SELECT n.*, COALESCE(p.name, 'Family') who FROM notes n LEFT JOIN people p ON p.id=n.person_id WHERE n.case_id=? ORDER BY n.id DESC", cid),
            calls=E.q("SELECT id,direction,role,purpose,person_name,line,attempt,status,brief,outcome,transcript,summary,cost,created,ended FROM calls WHERE case_id=? ORDER BY id DESC", cid),
            events=E.q("SELECT * FROM events WHERE case_id=? ORDER BY id DESC LIMIT 200", cid))
    return out

PHONE = re.compile(r"^\+91[6-9]\d{9}$")
class NewCase(BaseModel): name: str; phone: str = ""; mode: str = "sim"; auto_centre: bool = False; consent: bool = False; full_test: bool = False
@app.post("/api/cases")
def new_case(b: NewCase):
    if HOSTED and b.mode == "phone":
        return hosted.start(E, b, SEC["tools"], PLACED)
    if b.mode == "phone":
        if not ARGS.allow_calls: raise HTTPException(400, "Real calls are switched off. Restart with --allow-calls.")
        if not PHONE.match(b.phone): raise HTTPException(400, "Enter the phone as +91 and ten digits.")
        if E.one("SELECT 1 FROM cases WHERE contact_phone=? AND contact_dnc=1", b.phone): raise HTTPException(409, "This number asked not to be called, so a new call is blocked.")
        same = next((c for c in E.q("SELECT code FROM cases WHERE contact_phone=? AND state!='closed'", b.phone)), None)
        if same: raise HTTPException(409, f"{same['code']} is already open for this phone. Close it first, or continue with it.")
    elif b.mode != "sim": raise HTTPException(400, "Unknown mode")
    return {"id": E.new_case(b.name.strip()[:40] or "Family", b.phone if b.mode == "phone" else "sim-0", b.mode, auto_centre=b.auto_centre)}

class Person(BaseModel): kind: str; name: str; area: str; phone: str = ""; consent: bool = False; blood_group: str = ""; sex: str = ""; age: int = 0; weight: int = 0
def opted_out(phone): return E.one("SELECT 1 FROM people WHERE phone=? AND dnc=1", phone)
@app.post("/api/people")
def add_person(b: Person):
    name, group = b.name.strip()[:40], norm_group(b.blood_group)
    if b.kind not in ("centre", "donor") or not name: raise HTTPException(400, "Enter a name.")
    if DIRECTORY and not DIRECTORY.area(b.area): raise HTTPException(400, "That area is not on our Bengaluru map. Try a nearby locality.")
    if b.kind == "donor" and not (group and b.sex in ("M", "F") and 18 <= b.age <= 65 and 30 <= b.weight <= 250): raise HTTPException(400, "A donor needs a blood group, sex, age from 18 to 65 and weight in kg.")
    if b.phone:
        if not (b.consent and PHONE.match(b.phone)): raise HTTPException(400, "A real phone needs +91 and ten digits, and the person's agreement.")
        if opted_out(b.phone): raise HTTPException(409, "This number asked not to be called.")
        if E.one("SELECT 1 FROM people WHERE phone=? AND kind=?", b.phone, b.kind): raise HTTPException(409, f"A {b.kind} with this phone is already listed.")
    with E.tx():
        pid = E.x("INSERT INTO people(kind,name,phone,line,script,area,rank,blood_group,sex,age,weight) VALUES(?,?,?,?,?,?,99,?,?,?,?)", b.kind, name, b.phone or "sim", "phone" if b.phone else "sim", "ok" if b.kind == "donor" else "slots", b.area.strip()[:60], *((group, b.sex, b.age, b.weight) if b.kind == "donor" else (None,) * 4))
        if not b.phone: E.set("people", pid, phone=f"sim-{pid}")
        E.person_added(pid)
    return {"id": pid}

class Line(BaseModel): name: str; phone: str = ""; line: str; consent: bool = False
@app.post("/api/people/{pid}")
def person(pid: int, b: Line):
    if b.line == "phone" and not (b.consent and PHONE.match(b.phone)): raise HTTPException(400, "A real phone needs +91 and ten digits, and the person's agreement.")
    if b.line == "phone" and opted_out(b.phone): raise HTTPException(409, "This number asked not to be called.")
    E.set("people", pid, name=b.name.strip()[:40], line="phone" if b.line == "phone" else "sim", phone=b.phone if b.line == "phone" else f"sim-{pid}")
    return {"ok": True}

@app.post("/api/cases/{cid}/{action}")
def act(cid: int, action: str):
    with E.tx():
        c = E.one("SELECT * FROM cases WHERE id=?", cid)
        if not c or c["state"] == "closed": raise HTTPException(400, "This case is closed.")
        if action == "cancel": E.close(c, "cancelled", "cancelled by the coordinator")
        elif action == "resume": E.new_round(c, "coordinator") if c["blocked"] else E.handled(cid)
        elif action == "recheck": E.set("cases", cid, stock_state="none"); E.log(cid, "coordinator", "Asked for a fresh stock search")
        else: raise HTTPException(404)
    return {"ok": True}

@app.post("/api/jobs/{jid}/run")
def run_job(jid: int):
    j = E.one("SELECT * FROM jobs WHERE id=? AND state='pending'", jid)
    if not j: raise HTTPException(400, "That step is no longer waiting.")
    E.set("jobs", jid, due=time.time()); E.log(j["case_id"], "coordinator", f"Moved the {j['kind']} call forward to now")
    return {"ok": True}

def centre_key(key):
    if not secrets.compare_digest(key, SEC["centre"]): raise HTTPException(404)
@app.get("/centre/{key}")
def centre_page(key: str): centre_key(key); return page("centre.html")
@app.get("/api/centre/{key}")
def centre_state(key: str):
    centre_key(key)
    rows = E.q("""SELECT b.id, b.state, b.code, p.name donor, s.start, q.name centre, c.blood_group, c.component FROM bookings b JOIN people p ON p.id=b.donor_id JOIN slots s ON s.id=b.slot_id
        JOIN people q ON q.id=s.centre_id JOIN cases c ON c.id=b.case_id WHERE c.state!='closed' AND b.state IN ('booked','confirmed','arrived','accepted','donated','unit_ready') ORDER BY s.start""")
    for r in rows: r.pop("code"); r["next"] = NEXT.get(r["state"], [])  # only the donor has the PIN, so staff must get it from the donor
    holds = E.q("SELECT r.case_id, r.centre_id, r.held, r.hold_until, r.collect_from, p.name centre, c.code, c.blood_group, c.component FROM centre_replies r JOIN people p ON p.id=r.centre_id JOIN cases c ON c.id=r.case_id WHERE r.hold_state='held' AND c.state!='closed'")
    return {"donors": rows, "holds": holds}
class Update(BaseModel): status: str; booking_id: int; pin: str = ""
@app.post("/api/centre/{key}/donor")
def centre_update(key: str, b: Update):
    centre_key(key); r = E.one("SELECT * FROM bookings WHERE id=?", b.booking_id)
    if not r or b.status not in NEXT.get(r["state"], []): raise HTTPException(400, "That step does not fit this donor right now. The page has been refreshed.")
    r = E.centre_report(b.booking_id, b.status, "centre staff", b.pin)
    if not r["ok"]: raise HTTPException(400, "Enter the donor's four digit PIN to finish the donation." if r.get("needs_pin") else r["say"])
    return r
class Hold(BaseModel): case_id: int; centre_id: int; release: bool = False
@app.post("/api/centre/{key}/hold")
def hold(key: str, b: Hold):
    centre_key(key); r = (E.release_hold if b.release else E.issue_hold)(b.case_id, b.centre_id, "centre staff")
    if not r["ok"]: raise HTTPException(400, r["say"])
    return r

if __name__ == "__main__":
    if HOSTED:
        threading.Thread(target=loop, daemon=True).start()
        uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", "8787")), access_log=False)
        raise SystemExit
    if ARGS.allow_calls and not ARGS.public_url: ap.error("--allow-calls needs --public-url so Bolna can reach the tools")
    if ARGS.public_url:
        print("Updating the five Bolna agents..."); 
        try: bolna.sync(ARGS.public_url.rstrip("/"), SEC["tools"])
        except RuntimeError as e: raise SystemExit(str(e))
        try: NUMBER = bolna.link_number()
        except Exception as e: print("Incoming calls are not set up:", e)
        print("Families can call", NUMBER) if NUMBER else print("No phone number on this Bolna account yet, so families cannot call in.")
    threading.Thread(target=loop, daemon=True).start()
    print(f"Dashboard: http://localhost:{ARGS.port}  | real calls: {'ON' if ARGS.allow_calls else 'off'}")
    uvicorn.run(app, host="127.0.0.1", port=ARGS.port, log_level="warning")
