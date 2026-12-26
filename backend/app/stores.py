"""MongoDB (full district dossiers, chat log, weather refreshes) and Redis (cache, rate limit)."""
import json
from functools import wraps

from . import config

_mongo = None
_redis = None


def mongo():
    global _mongo
    if _mongo is None:
        if config.MONGO_URL.startswith("mock://"):
            import mongomock
            _mongo = mongomock.MongoClient()[config.MONGO_DB]
        else:
            from pymongo import MongoClient
            _mongo = MongoClient(config.MONGO_URL, serverSelectionTimeoutMS=3000)[config.MONGO_DB]
    return _mongo


def redis_client():
    global _redis
    if _redis is None:
        if config.REDIS_URL.startswith("fake://"):
            import fakeredis
            _redis = fakeredis.FakeStrictRedis(decode_responses=True)
        else:
            import redis
            _redis = redis.Redis.from_url(config.REDIS_URL, decode_responses=True, socket_connect_timeout=2, socket_timeout=2)
    return _redis


def reset_stores() -> None:
    global _mongo, _redis
    _mongo = _redis = None


def cached(prefix: str, ttl: int | None = None):
    """Cache a function's JSON result in Redis. If Redis is down the function just runs (no cache)."""
    def deco(fn):
        @wraps(fn)
        def wrapper(*a, **kw):
            k = f"nidaan:{prefix}:{json.dumps([a, kw], sort_keys=True, default=str)}"
            try:
                hit = redis_client().get(k)
                if hit is not None:
                    return json.loads(hit)
            except Exception:
                return fn(*a, **kw)
            out = fn(*a, **kw)
            try:
                redis_client().set(k, json.dumps(out, default=str), ex=ttl or config.CACHE_TTL)
            except Exception:
                pass
            return out
        return wrapper
    return deco


def clear_cache() -> int:
    try:
        r = redis_client()
        keys = list(r.scan_iter("nidaan:*"))
        return r.delete(*keys) if keys else 0
    except Exception:
        return 0


def rate_limited(who: str, limit: int) -> bool:
    try:
        r = redis_client()
        k = f"nidaan:rate:{who}"
        n = r.incr(k)
        if n == 1:
            r.expire(k, 60)
        return n > limit
    except Exception:
        return False
