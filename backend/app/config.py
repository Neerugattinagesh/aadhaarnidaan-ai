"""Settings, all read from environment variables (or a .env file in the project root)."""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def _load_env_file() -> None:
    f = ROOT / ".env"
    if not f.exists():
        return
    for line in f.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip("'\""))


_load_env_file()


def env(name: str, default: str = "") -> str:
    return os.environ.get(name) or default


# PostgreSQL (with the TimescaleDB extension). SQLite is used only for tests and quick tries.
DATABASE_URL = env("DATABASE_URL", "sqlite:///./nidaan.db")
# "mock://" gives an in-memory MongoDB for tests.
MONGO_URL = env("MONGO_URL", "mongodb://localhost:27017")
MONGO_DB = env("MONGO_DB", "nidaan")
# "fake://" gives an in-memory Redis for tests.
REDIS_URL = env("REDIS_URL", "redis://localhost:6379/0")
DATA_DIR = Path(env("DATA_DIR", str(ROOT / "public" / "data" / "diagnosis")))
CORS_ORIGINS = [o for o in env("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",") if o]
CACHE_TTL = int(env("CACHE_TTL", "600"))
ASK_PER_MINUTE = int(env("ASK_PER_MINUTE", "20"))
