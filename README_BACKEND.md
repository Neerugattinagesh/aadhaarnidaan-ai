# AadhaarNidaan AI: full architecture (v9.21)

```
Frontend (React + Vite, Tailwind, Recharts, Leaflet, Redux Toolkit, Axios)
        |  REST (Axios)
FastAPI  ---- LangGraph agent (Gemini / Groq / OpenRouter / Ollama) with 10 data tools
   |   |   \
   |   |    Redis        cache, rate limit, Celery broker
   |   MongoDB           781 district dossiers, chat log, weather refreshes
   PostgreSQL + TimescaleDB   districts, recommendations, monthly updates (hypertable)
Celery worker + beat     nightly reseed, monthly weather refresh (Open-Meteo)
Python pipeline          builds public/data/diagnosis/*.json (the source the databases are loaded from)
```

## Run it (Windows, Docker Desktop running)

```powershell
cd C:\nidaan\aadhaarnidaan-ai
copy .env.example .env      # skip if .env exists
notepad .env                # set GEMINI_API_KEY=... and LLM_MODEL=gemini-3.8-flash ; uncomment VITE_API_URL=http://localhost:8000
docker compose up --build   # first start takes a few minutes: db, mongo, redis, seed, api, worker, beat
```

In a second terminal: `npm install` then `npm run dev`, and open http://localhost:5173.

- Check the API: http://localhost:8000/api/health (shows district count, Mongo/Redis status, and whether the AI provider is configured) and http://localhost:8000/docs (interactive API list).
- Without `VITE_API_URL` the website works exactly as before from the static files, with the Node assistant (`npm run dev:all`).
- The `seed` container copies `public/data/diagnosis` into the databases and exits. It never changes the source files. Re-run with `docker compose run --rm seed`.
- No Docker? `npm run api` runs FastAPI against SQLite with `MONGO_URL=mock://` and `REDIS_URL=fake://` set in `.env`, but data then lives only in memory for Mongo and Redis, so use Docker for real use.

## What each piece does

| Piece | Where | Role |
|---|---|---|
| FastAPI | `backend/app/main.py` | `/api/index`, `/api/national`, `/api/districts`, `/api/districts/{file}`, `/timeline`, `/recommendations`, `/api/rank`, `/api/ask`, `/api/health` |
| LangGraph | `backend/app/agent.py` | ReAct agent. Tools: find_district, district_profile, district_section, district_recommendations, rank_districts, compare_districts, state_summary, national_overview, list_metrics, update_timeline |
| PostgreSQL | `backend/app/db.py` | `districts` (flat table of every indicator for ranking), `recommendations` |
| TimescaleDB | `backend/app/db.py` | `monthly_updates` becomes a hypertable on `month` when the extension exists (the compose image has it); plain PostgreSQL and SQLite still work |
| MongoDB | `backend/app/stores.py` | full dossiers (`dossiers`), `chat_log`, `weather_latest` |
| Redis | `backend/app/stores.py` | caches the index and national summary (10 min), limits `/api/ask` to 20 per minute per user, Celery broker |
| Celery | `backend/app/celery_app.py` | `nidaan.reseed` nightly 02:30 IST; `nidaan.refresh_weather` on the 3rd of each month |
| Redux Toolkit | `src/store/index.ts` | diagnosis index and national data loaded once and shared; the Ask Nidaan conversation |
| Axios | `src/services/http.ts` | every REST call, one error format |
| Python pipeline | `pipeline/` | unchanged; run `python pipeline/run_all.py`, then `docker compose run --rm seed` |

The AI rules are unchanged: every number comes from a tool, estimates are labelled, missing values are not zero, causes are graded by evidence strength.

## Tests

- Backend: `npm run api:test` (7 tests: seed, queries, REST routes, Aadhaar-number blocking, agent tool chaining with a scripted model).
- Node assistant: `npm run agent:test`.
- Verified in development on real PostgreSQL 16 and Redis; Docker Compose, TimescaleDB, a real MongoDB and Celery running with a worker were not run in the build environment, so the first `docker compose up` is their first full run. Please report any error text.

## Notes and limits

- The Celery weather job stores last month's rain and temperature in MongoDB. The district weather panel still reads the pipeline's weather file.
- Authentication is still the prototype login. Put the API behind real auth before any public use.
- The ML parts are unchanged: ridge + XGBoost forecasts in the pipeline; anomaly detection, DCRI and the MBU camp rule are rules and formulas.
