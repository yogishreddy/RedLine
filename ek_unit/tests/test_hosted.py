import pytest
from fastapi.testclient import TestClient
import server
import hosted
import bolna
from engine import Engine


@pytest.fixture
def operator(monkeypatch, tmp_path):
    url = "https://example.onrender.com"
    password = "test-only-operator-password"
    monkeypatch.setattr(hosted, "URL", url)
    monkeypatch.setattr(hosted, "PASSWORD", password)
    monkeypatch.setattr(hosted, "READY", True)
    monkeypatch.setattr(hosted, "PHONE", "+919000000000")
    monkeypatch.setenv("RENDER_SERVICE_ID", "srv-test")
    monkeypatch.setattr(server, "HOSTED", True)
    monkeypatch.setattr(server, "hosted", hosted, raising=False)
    monkeypatch.setattr(server.ARGS, "allow_calls", True)
    monkeypatch.setattr(server.ARGS, "call_limit", hosted.LIMIT)
    monkeypatch.setattr(server, "PLACED", 0)
    monkeypatch.setattr(server, "E", Engine(":memory:", "demo", dialer=server.dial))
    monkeypatch.setattr(bolna, "IDS", str(tmp_path / "ids.json"))
    server.seed()
    calls = []
    def api(method, path, body=None):
        calls.append((method, path, body))
        if path == "/v2/agent/all": return 200, []
        if path == "/v2/agent": return 201, {"agent_id": "intake-id"}
        if path == "/call": return 200, {"execution_id": "test-id"}
        raise AssertionError(path)
    monkeypatch.setattr(bolna, "api", api)
    client = TestClient(server.app, base_url=url, headers={"Origin": url})
    client.auth = ("operator", password)
    return client, calls


def test_private(operator, monkeypatch):
    client, calls = operator
    public = TestClient(server.app)
    assert public.get("/healthz").status_code == 200
    for path in ("/", "/api/state", "/centre/" + server.SEC["centre"], "/ui/dashboard.js"):
        assert public.get(path).status_code == 401
    assert public.post("/hook/decline", json={}).status_code == 403
    assert client.get("/api/state").json()["hosted"]
    assert client.post("/api/cases", headers={"origin":"https://other.example"}, json={}).status_code == 403
    assert client.post("/api/people", json={}).status_code == 403
    monkeypatch.setattr(hosted, "PASSWORD", "")
    assert public.get("/").status_code == 503
    assert not calls


def test_one_call(operator):
    client, calls = operator
    data = dict(name="Test", phone=hosted.PHONE, mode="phone", consent=True)
    for changed in (dict(phone="+918000000000"), dict(consent=False)):
        assert client.post("/api/cases", json=data | changed).status_code == 400
    assert not calls
    cid = client.post("/api/cases", json=data).json()["id"]
    assert client.post("/api/cases", json=data).status_code == 409
    e = server.E
    e.tick()
    assert calls[-1][1] == "/call"
    assert calls[-1][2]["recipient_phone_number"] == hosted.PHONE
    assert calls[-1][2]["agent_id"] == "intake-id"
    e.end_call(1, "no-answer")
    e.tick()
    assert e.one("SELECT state FROM cases WHERE id=?", cid)["state"] == "closed"
    assert len(calls) == 3
    with pytest.raises(RuntimeError, match="TEST_PHONE"):
        server.dial(None, {"line":"phone", "phone":"+918000000000"}, {})


def test_multi(operator):
    client, calls = operator
    data = dict(name="Test", phone=hosted.PHONE, mode="phone", consent=True, full_test=True)
    cid = client.post("/api/cases", json=data).json()["id"]
    e = server.E
    case = e.one("SELECT * FROM cases WHERE id=?", cid)
    for role, pid in [("centre", 1), ("donor", 4), ("centre", 2)]:
        kid = e.queue_call(case, role, "stock", 1, e.person(pid))
        k = e.one("SELECT * FROM calls WHERE id=?", kid)
        assert k["line"] == ("sim" if pid == 2 else "phone")
        if k["line"] == "phone": assert k["phone"] == hosted.PHONE
