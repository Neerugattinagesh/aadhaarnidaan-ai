import os

os.environ.update({"DATABASE_URL": "sqlite:///./test_nidaan.db", "MONGO_URL": "mock://", "REDIS_URL": "fake://", "GEMINI_API_KEY": "", "GROQ_API_KEY": ""})

import pytest
from fastapi.testclient import TestClient
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage
from langchain_core.outputs import ChatGeneration, ChatResult

from app import queries as q
from app.main import app
from app.seed import seed


@pytest.fixture(scope="module", autouse=True)
def db():
    if os.path.exists("test_nidaan.db"):
        os.remove("test_nidaan.db")
    info = seed()
    yield info
    os.remove("test_nidaan.db")


def test_seed_counts(db):
    assert db["districts"] == 781 and db["monthly_rows"] > 10000 and db["dossiers"] == 781


def test_profile_and_fuzzy():
    assert q.profile("chitor")["district"] == "Chittoor"
    assert "error" in q.profile("Atlantis")


def test_rank_skips_missing_and_rejects_unknown():
    r = q.rank("nfhs_health_insurance", "asc", 5)
    assert len(r["rows"]) == 5 and all(isinstance(x["nfhs_health_insurance"], (int, float)) for x in r["rows"])
    assert "error" in q.rank("nonsense")


def test_timeline_from_timeseries_table():
    t = q.timeline("andhra-pradesh|chittoor")
    assert len(t) >= 12 and t[0]["month"] < t[-1]["month"]


def test_api_routes():
    c = TestClient(app)
    assert c.get("/api/health").json()["districts"] == 781
    assert len(c.get("/api/index").json()) == 781
    assert c.get("/api/districts/andhra-pradesh__chittoor").json()["district"] == "Chittoor"
    assert c.get("/api/districts/andhra-pradesh__chittoor/timeline").status_code == 200
    assert c.get("/api/districts/nope__nope").status_code == 404
    assert c.get("/api/rank", params={"metric": "dcri", "limit": 3}).json()["rows"][0]["tier"]


def test_ask_not_configured_and_aadhaar_blocked():
    c = TestClient(app)
    r = c.post("/api/ask", json={"messages": [{"role": "user", "content": "hi"}]})
    assert r.status_code == 503 and r.json()["error"] == "not_configured"
    r = c.post("/api/ask", json={"messages": [{"role": "user", "content": "my number is 1234 5678 9012"}]})
    assert r.json()["blocked"] == "aadhaar_number"


class Scripted(BaseChatModel):
    script: list = []
    i: int = 0

    @property
    def _llm_type(self):
        return "scripted"

    def bind_tools(self, tools, **kw):
        return self

    def _generate(self, messages, stop=None, run_manager=None, **kw):
        m = self.script[self.i]
        self.i += 1
        return ChatResult(generations=[ChatGeneration(message=m)])


def test_agent_chains_tools_and_returns_trace():
    from app.agent import run_agent
    llm = Scripted(script=[
        AIMessage("", tool_calls=[{"name": "find_district", "args": {"query": "chittor"}, "id": "1"}]),
        AIMessage("", tool_calls=[{"name": "district_section", "args": {"district": "Chittoor", "section": "connectivity"}, "id": "2"}]),
        AIMessage("done")])
    out = run_agent([{"role": "user", "content": "internet in chittor?"}], llm=llm)
    assert out["answer"] == "done"
    assert [(t["tool"], t["ok"]) for t in out["trace"]] == [("find_district", True), ("district_section", True)]
