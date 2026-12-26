"""FastAPI backend: REST API for the dashboard and the /api/ask endpoint for the AI agent."""
import re
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from . import agent, config, queries as q
from .db import District, init_db, session
from .stores import mongo, rate_limited

AADHAAR_LIKE = re.compile(r"\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b")


@asynccontextmanager
async def lifespan(_app):
    init_db()
    yield


app = FastAPI(title="AadhaarNidaan AI API", version="1.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=config.CORS_ORIGINS, allow_methods=["*"], allow_headers=["*"])


def _key(file_or_key: str) -> str:
    return file_or_key.replace("__", "|", 1) if "|" not in file_or_key else file_or_key


@app.get("/api/health")
def health():
    _llm, label = agent.make_llm()
    with session() as s:
        n = s.query(District).count()
    stores = {}
    for name, fn in (("mongo", lambda: mongo().command("ping") if hasattr(mongo(), "command") else True), ("redis", lambda: __import__("app.stores", fromlist=["x"]).redis_client().ping())):
        try:
            fn()
            stores[name] = "ok"
        except Exception as e:
            stores[name] = f"unavailable: {str(e)[:80]}"
    return {"ok": True, "districts": n, "stores": stores, "assistant_configured": _llm is not None, "provider": label if _llm else None,
            "reason": None if _llm else label}


@app.get("/api/index")
def index():
    return q.index_rows()


@app.get("/api/national")
def national():
    return q.national()


@app.get("/api/districts")
def districts(state: str | None = None, tier: str | None = None, search: str | None = None, limit: int = 50):
    rows = [r for r in q._all_rows() if (not state or q.norm(state) in q.norm(r["state"])) and (not tier or r.get("tier") == tier)
            and (not search or q.norm(search) in q.norm(r["district"]))]
    rows.sort(key=lambda r: (r.get("rank") is None, r.get("rank") or 0))
    return {"count": len(rows), "rows": rows[: max(1, min(limit, 800))]}


@app.get("/api/districts/{file}")
def district(file: str):
    d = q.dossier(_key(file.removesuffix(".json")))
    if not d:
        raise HTTPException(404, "District not found")
    return d


@app.get("/api/districts/{file}/timeline")
def timeline(file: str):
    rows = q.timeline(_key(file.removesuffix(".json")))
    if not rows:
        raise HTTPException(404, "No monthly data for this district")
    return rows


@app.get("/api/districts/{file}/recommendations")
def recs(file: str):
    return q.list_recs(_key(file.removesuffix(".json")))


@app.get("/api/rank")
def rank(metric: str, order: str = "desc", limit: int = 10, state: str | None = None, tier: str | None = None):
    out = q.rank(metric, order, limit, state, tier)
    if "error" in out:
        raise HTTPException(400, out["error"])
    return out


class Msg(BaseModel):
    role: str = Field(pattern="^(user|assistant)$")
    content: str = Field(min_length=1, max_length=4000)


class Ask(BaseModel):
    messages: list[Msg] = Field(min_length=1, max_length=40)
    context: str = Field(default="", max_length=300)
    voice: bool = False


def _fail(status: int, code: str, message: str):
    return JSONResponse({"error": code, "message": message}, status_code=status)


@app.post("/api/ask")
def ask(body: Ask, request: Request):
    if rate_limited(request.client.host if request.client else "x", config.ASK_PER_MINUTE):
        return _fail(429, "rate_limited", "Too many questions. Please wait a minute.")
    last = body.messages[-1]
    if last.role != "user":
        return _fail(400, "bad_request", "The last message must be from the user.")
    if AADHAAR_LIKE.search(last.content):
        return {"answer": "Please do not share Aadhaar numbers here. I do not need them. Ask again without the number.", "trace": [], "blocked": "aadhaar_number"}
    llm, label = agent.make_llm()
    if llm is None:
        return _fail(503, "not_configured", f"The assistant is not set up. {label}")
    try:
        out = agent.run_agent([m.model_dump() for m in body.messages[-12:]], body.context, body.voice, llm)
    except Exception as e:  # map provider errors to messages a person can act on
        msg = str(e)
        low = msg.lower()
        print("assistant error:", re.sub(r"(AIza|gsk_|sk-or-)[\w-]+", "[redacted]", msg)[:300])
        if any(t in low for t in ("api key", "invalid auth", "401", "403", "permission")):
            return _fail(502, "bad_key", "The AI provider rejected the API key. Check the key in .env.")
        if any(t in low for t in ("no longer available", "not found", "404", "unknown model")):
            return _fail(502, "bad_model", f"The AI provider does not know this model. Set LLM_MODEL in .env. ({msg[:160]})")
        if any(t in low for t in ("429", "quota", "rate", "resource_exhausted", "529")):
            return _fail(503, "busy", "The free AI quota is used up for the moment. Wait a minute and try again.")
        if any(t in low for t in ("connect", "timed out", "unreachable")):
            return _fail(503, "unreachable", "Cannot reach the AI service. Check your internet connection (or that Ollama is running).")
        return _fail(502, "upstream", "The assistant could not answer right now.")
    try:
        mongo()["chat_log"].insert_one({"question": last.content[:500], "tools": [t["tool"] for t in out["trace"]], "context": body.context})
    except Exception:
        pass  # logging must never break an answer
    return out
