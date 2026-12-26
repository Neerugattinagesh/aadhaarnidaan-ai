"""Loads the pipeline output (public/data/diagnosis) into PostgreSQL/TimescaleDB and MongoDB.

Run: python -m app.seed      (safe to repeat; it replaces the database copy, never the source files)
"""
import json
from datetime import date

from . import config
from .db import District, MonthlyUpdate, Recommendation, init_db, session
from .stores import clear_cache, mongo


def _read(name):
    f = config.DATA_DIR / f"{name}.json"
    return json.loads(f.read_text(encoding="utf-8")) if f.exists() else []


def _flat(idx, extras):
    r = {"key": idx["key"], "state": idx["state"], "district": idx["district"], "tier": idx.get("tier"), "status": idx.get("status")}
    for k, v in idx.items():
        if k == "components" and isinstance(v, dict):
            for c, x in v.items():
                r[f"component_{c}"] = x
        elif k not in ("key", "file", "state", "district") and isinstance(v, (int, float, bool, str)):
            r[k] = v
    for prefix, src in extras:
        for k, v in (src.get(idx["key"]) or {}).items():
            if k not in ("key", "state", "district", "top_school") and isinstance(v, (int, float, bool, str)):
                r[f"{prefix}{k}"] = v
    return r


def seed(with_dossiers: bool = True) -> dict:
    info = init_db()
    index = _read("index")
    if not index:
        raise SystemExit(f"No index.json in {config.DATA_DIR}. Run the pipeline first.")
    by = lambda n: {r["key"]: r for r in _read(n)}  # noqa: E731
    extras = [("mbu_", by("mbu")), ("socio_", by("socioeconomic")), ("migration_", by("migration")), ("nfhs_", by("schemes_district"))]

    s = session()
    s.query(MonthlyUpdate).delete()
    s.query(Recommendation).delete()
    s.query(District).delete()
    for i in index:
        s.add(District(key=i["key"], file=i["file"], state=i["state"], district=i["district"], tier=i.get("tier"), dcri=i.get("dcri"),
                       rank=i.get("rank"), population_2025_est=i.get("population_2025_est"), centres=i.get("centres"),
                       lat=i.get("lat"), lon=i.get("lon"), index_row=i, flat=_flat(i, extras)))
    for r in _read("recommendations"):
        s.add(Recommendation(district_key=r["key"], code=r["code"], title=r["title"], priority=r.get("priority"), evidence_strength=r.get("evidence_strength")))
    s.commit()

    months = dossiers = 0
    col = mongo()["dossiers"]
    if with_dossiers:
        col.delete_many({})
    for n, i in enumerate(index):
        f = config.DATA_DIR / "districts" / i["file"]
        if not f.exists():
            continue
        d = json.loads(f.read_text(encoding="utf-8"))
        for t in d.get("timeline") or []:
            y, m = map(int, t["month"].split("-"))
            s.add(MonthlyUpdate(district_key=i["key"], month=date(y, m, 1), total=t.get("total"), bio=t.get("bio"), demo=t.get("demo"),
                                bio_5_17=t.get("bio_5_17"), demo_5_17=t.get("demo_5_17"), partial=bool(t.get("partial"))))
            months += 1
        if with_dossiers:
            col.replace_one({"_id": i["key"]}, {"_id": i["key"], **d}, upsert=True)
            dossiers += 1
        if n % 25 == 24:
            s.commit()
    s.commit()
    s.close()
    mongo()["meta"].replace_one({"_id": "national"}, {"_id": "national", **(json.loads((config.DATA_DIR / "national.json").read_text(encoding="utf-8")) if (config.DATA_DIR / "national.json").exists() else {})}, upsert=True)
    clear_cache()
    return {**info, "districts": len(index), "monthly_rows": months, "dossiers": dossiers}


if __name__ == "__main__":
    print(seed())
