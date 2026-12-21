"""Render-only controls for a private, single-number phone test."""
import base64
import os
import re
import secrets
import threading

from fastapi import HTTPException
from fastapi.responses import HTMLResponse, JSONResponse

import bolna

URL = os.getenv("RENDER_EXTERNAL_URL", "").rstrip("/")
PHONE = os.getenv("TEST_PHONE", "").strip()
PASSWORD = os.getenv("OPERATOR_PASSWORD", "")
READY = bool(URL.startswith("https://") and os.getenv("BOLNA_API_KEY", "").strip()
             and re.fullmatch(r"\+91[6-9][0-9]{9}", PHONE))
LOCK = threading.Lock()
LIMIT = 5


def gate(req):
    path = req.url.path
    if path == "/healthz":
        return JSONResponse({"ok": True})
    if path.startswith("/hook/"):
        return None  # server.hook checks the independent tool secret
    if path.startswith("/inbound/"):
        return JSONResponse({}, 404)
    if len(PASSWORD) < 16:
        return HTMLResponse("<title>RedLine</title><h1>RedLine live testing is locked</h1>"
                            "<p>The operator has not finished setup.</p>"
                            '<a href="https://redline-ai.onrender.com/">Open the public demo</a>', 503)
    expected = b"Basic " + base64.b64encode(("operator:" + PASSWORD).encode())
    if not secrets.compare_digest(req.headers.get("authorization", "").encode(), expected):
        return JSONResponse({"detail": "Operator login required"}, 401,
                            headers={"WWW-Authenticate": 'Basic realm="RedLine operator"'})
    if req.method == "POST" and req.headers.get("origin") != URL:
        return JSONResponse({"detail": "Wrong origin"}, 403)
    if path.startswith("/api/people"):
        return JSONResponse({"detail": "Contacts are fixed for this test."}, 403)
    return None


def prepare(role, secret):
    """Reuse only a dedicated test agent named for this Render service."""
    have = bolna.ids()
    if role in have:
        return
    name = f"RedLine test {os.environ['RENDER_SERVICE_ID']} {role}"
    status, agents = bolna.api("GET", "/v2/agent/all")
    if status != 200 or not isinstance(agents, list):
        raise RuntimeError(f"Bolna agent lookup failed (HTTP {status}). Check BOLNA_API_KEY.")
    matches = [a for a in agents if a.get("agent_name") == name]
    if len(matches) > 1:
        raise RuntimeError("Duplicate RedLine test agents in Bolna. Check the agent list.")
    cfg = bolna.agent_config(role, URL, secret)
    config = cfg["agent_config"]
    config["agent_name"] = name
    config["agent_welcome_message"] = "This is a RedLine test. Please use fictional details. " + config["agent_welcome_message"]
    task = config["tasks"][0]
    task["task_config"]["call_terminate"] = 180
    llm = task["tools_config"]["llm_agent"]["llm_config"]
    llm.update(model="gpt-4.1-mini", max_tokens=250)
    llm.pop("reasoning_effort", None)
    agent_id = matches[0]["id"] if matches else None
    status, result = (bolna.api("PUT", f"/v2/agent/{agent_id}", cfg) if agent_id
                      else bolna.api("POST", "/v2/agent", cfg))
    if status not in (200, 201) or not isinstance(result, dict):
        raise RuntimeError(f"Bolna agent setup failed (HTTP {status}). Check the account and agent configuration.")
    have[role] = agent_id or result.get("agent_id")
    if not have[role]:
        raise RuntimeError("Bolna did not return an agent ID.")
    import json
    with open(bolna.IDS + ".tmp", "w") as f:
        json.dump(have, f)
    os.replace(bolna.IDS + ".tmp", bolna.IDS)


def start(engine, request, secret, placed):
    if not READY:
        raise HTTPException(503, "Set BOLNA_API_KEY and TEST_PHONE in Render first.")
    if request.phone != PHONE or not request.consent:
        raise HTTPException(400, "Confirm consent and enter the exact TEST_PHONE configured in Render.")
    with LOCK:
        if placed >= LIMIT:
            raise HTTPException(429, "Call limit reached for this server run.")
        if engine.one("SELECT 1 FROM cases WHERE mode='phone' AND state!='closed'"):
            raise HTTPException(409, "Finish the current phone test first.")
        if engine.one("SELECT 1 FROM cases WHERE contact_phone=? AND contact_dnc=1", PHONE):
            raise HTTPException(409, "This number opted out.")
        try:
            prepare("intake", secret)
        except RuntimeError as exc:
            raise HTTPException(502, str(exc)) from None
        except Exception:
            raise HTTPException(502, "Could not connect to Bolna. Please retry.") from None
        script = "test_full" if request.full_test else "test_once"
        return {"id": engine.new_case(request.name.strip()[:40] or "Family", PHONE, "phone", script)}
