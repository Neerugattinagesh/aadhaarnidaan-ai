"""Read-side queries shared by the REST API and the AI agent. Every number comes from the databases."""
import re
import unicodedata

from sqlalchemy import select

from .db import District, MonthlyUpdate, Recommendation, session
from .stores import cached, mongo

SECTIONS = ["headline", "dcri", "trend", "peer", "migration", "enrolment", "secc", "biometric", "demographic", "migration_census",
            "socioeconomic", "scheme_context", "connectivity", "weather", "population", "enrolment_review", "quality_flags",
            "infrastructure", "child_mbu", "forecast", "anomalies", "recommendations", "audit", "timeline", "pincodes", "centre_list"]
MAXCHARS = 7000


def norm(s) -> str:
    s = unicodedata.normalize("NFKD", str(s or "")).lower().replace("&", " and ")
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def _lev(a: str, b: str) -> int:
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


def _all_rows() -> list[dict]:
    with session() as s:
        return [dict(r.flat) for r in s.scalars(select(District))]


def find(query: str, state: str | None = None) -> dict:
    """Exact, partial, then spelling-tolerant matching on district name."""
    q = norm(query)
    rows = [r for r in _all_rows() if not state or norm(state) in norm(r["state"])]
    if not q:
        return {"kind": "none", "matches": []}
    exact = [r for r in rows if norm(r["district"]) == q]
    if exact:
        return {"kind": "exact", "matches": exact}
    part = [r for r in rows if q in norm(r["district"]) or (len(norm(r["district"])) >= 4 and norm(r["district"]) in q)]
    if part:
        return {"kind": "partial", "matches": part}
    lim = 3 if len(q) >= 9 else 2 if len(q) >= 5 else 1
    fz = sorted(((_lev(q, norm(r["district"])), r) for r in rows), key=lambda x: x[0])
    fz = [r for d, r in fz if d <= lim]
    return {"kind": "fuzzy" if fz else "none", "matches": fz}


def resolve(district: str, state: str | None = None) -> dict:
    m = find(district, state)
    if len(m["matches"]) == 1:
        return {"ok": True, "row": m["matches"][0], "note": f'Matched "{district}" to {m["matches"][0]["district"]} by spelling' if m["kind"] == "fuzzy" else None}
    if m["matches"]:
        return {"ok": False, "ambiguous": True, "error": f'"{district}" matches more than one district. Ask which one, or add a state.',
                "options": [f'{r["district"]} ({r["state"]})' for r in m["matches"][:10]]}
    return {"ok": False, "error": f'No district called "{district}" in the data (781 districts).', "hint": "Try find_district with a shorter name."}


def metrics() -> dict[str, int]:
    out: dict[str, int] = {}
    for r in _all_rows():
        for k, v in r.items():
            if isinstance(v, (int, float)) and not isinstance(v, bool):
                out[k] = out.get(k, 0) + 1
    return out


def rank(metric: str, order="desc", limit=10, state=None, tier=None, mbu_condition=None, socio_band=None, min_value=None, max_value=None, also_show=None) -> dict:
    ms = metrics()
    if metric not in ms:
        return {"error": f'Unknown metric "{metric}". Use list_metrics.', "similar": [k for k in ms if norm(metric).replace(" ", "_") in k][:8]}
    rows = [r for r in _all_rows() if isinstance(r.get(metric), (int, float)) and not isinstance(r.get(metric), bool)]
    total = len(rows)
    if state:
        rows = [r for r in rows if norm(state) in norm(r["state"])]
    if tier:
        rows = [r for r in rows if r.get("tier") == tier]
    if mbu_condition:
        rows = [r for r in rows if r.get("mbu_condition") == mbu_condition]
    if socio_band:
        rows = [r for r in rows if norm(r.get("socio_band", "")) == norm(socio_band)]
    if min_value is not None:
        rows = [r for r in rows if r[metric] >= min_value]
    if max_value is not None:
        rows = [r for r in rows if r[metric] <= max_value]
    rows.sort(key=lambda r: r[metric], reverse=order != "asc")
    extra = [m for m in (also_show or []) if m in ms][:4]
    limit = max(1, min(30, int(limit or 10)))
    return {"metric": metric, "order": order, "districts_with_value_in_scope": len(rows), "districts_with_value_nationally": total,
            "rows": [{"district": r["district"], "state": r["state"], metric: r[metric], "tier": r.get("tier"), **{m: r.get(m) for m in extra}} for r in rows[:limit]],
            "caveat": "Missing values are skipped, not treated as zero. DCRI covers 659 ranked districts; TN and UP update files are truncated, so their rates are not computed."}


def compare(districts: list[str], metrics_: list[str] | None = None) -> dict:
    default = ["dcri", "rank", "tier", "population_2025_est", "centres", "holders_formula", "bio_per_1000_5_17", "bio_yoy", "enrol_per_1000",
               "component_access", "component_network", "component_child_mbu", "mbu_condition", "socio_index", "socio_band", "nfhs_health_insurance", "nfhs_women_literate"]
    picks, problems = [], []
    for raw in districts[:5]:
        name, _, st = str(raw).partition(",")
        r = resolve(name.strip(), st.strip() or None)
        (picks.append(r["row"]) if r["ok"] else problems.append({"asked": raw, **r}))
    ms = (metrics_ or default)[:20]
    return {"districts": [{"district": r["district"], "state": r["state"], **{m: r.get(m) for m in ms}} for r in picks], "problems": problems,
            "note": "null = not available for that district. holders_formula is an ESTIMATE."}


def state_summary(state: str, metric: str | None = None) -> dict:
    rows = [r for r in _all_rows() if norm(state) in norm(r["state"])]
    if not rows:
        return {"error": f'No state "{state}"', "suggestions": sorted({r["state"] for r in _all_rows()})}
    tiers: dict[str, int] = {}
    for r in rows:
        tiers[r.get("tier") or "UNRANKED"] = tiers.get(r.get("tier") or "UNRANKED", 0) + 1
    ranked = sorted([r for r in rows if isinstance(r.get("dcri"), (int, float))], key=lambda r: -r["dcri"])
    out = {"state": rows[0]["state"], "districts": len(rows), "tiers": tiers,
           "highest_dcri": [{"district": r["district"], "dcri": r["dcri"], "tier": r["tier"]} for r in ranked[:5]],
           "lowest_dcri": [{"district": r["district"], "dcri": r["dcri"], "tier": r["tier"]} for r in ranked[-5:]]}
    if metric:
        v = [r[metric] for r in rows if isinstance(r.get(metric), (int, float))]
        out["avg"] = {"metric": metric, "districts_with_value": len(v), "simple_mean_of_districts": round(sum(v) / len(v), 2) if v else None,
                      "note": "Unweighted mean of district values, not a population-weighted state figure."}
    return out


def _trim(v):
    if isinstance(v, list):
        return [_trim(x) for x in v[:12]] + ([f"... {len(v) - 12} more"] if len(v) > 12 else [])
    if isinstance(v, dict):
        return {k: _trim(x) for k, x in v.items()}
    return v[:400] + "..." if isinstance(v, str) and len(v) > 400 else v


def _fit(o):
    import json
    s = json.dumps(o, default=str)
    return o if len(s) <= MAXCHARS else {"truncated": True, "note": "Too long; showing the start. Ask for a narrower section.", "text": s[:MAXCHARS]}


def dossier(key: str) -> dict | None:
    d = mongo()["dossiers"].find_one({"_id": key})
    if d:
        d.pop("_id", None)
    return d


def profile(district: str, state: str | None = None) -> dict:
    r = resolve(district, state)
    if not r["ok"]:
        return r
    d = dossier(r["row"]["key"])
    if not d:
        return {"error": "Dossier missing for this district. Run: python -m app.seed"}
    mbu = d.get("child_mbu") or {}
    er = d.get("enrolment_review") or {}
    so = d.get("socioeconomic") or {}
    return _fit({
        "note": r.get("note"), "district": d["district"], "state": d["state"], "headline": d.get("headline"), "dcri": d.get("dcri"), "trend": d.get("trend"), "peer": d.get("peer"),
        "biometric": d.get("biometric"), "demographic": d.get("demographic"),
        "enrolment_review": {"level": er.get("level"), "enrolments": er.get("enrolments"), "per_1000": er.get("per_1000"), "denominator_check": er.get("denominator_check")},
        "child_mbu": {"camp_decision": mbu.get("camp_decision"), "proxy_percentile": mbu.get("proxy_percentile"), "shortfall_flag": mbu.get("shortfall_flag"), "yoy_same_months": mbu.get("yoy_same_months")},
        "anomalies": (d.get("anomalies") or [])[:5], "forecast_summary": ((d.get("forecast") or {}).get("forecast") or [])[:3],
        "socioeconomic": {"band": so.get("band"), "index": so.get("index"), "reliability": so.get("reliability"), "aspirational_district": so.get("aspirational")},
        "recommendations": [{"code": x.get("code"), "title": x.get("title"), "priority": x.get("priority"), "action": x.get("recommended_action"), "why": x.get("why")} for x in (d.get("recommendations") or [])[:4]],
        "quality_flags": d.get("quality_flags"), "sections_available": SECTIONS})


def section(district: str, sec: str, state: str | None = None, limit: int = 12) -> dict:
    r = resolve(district, state)
    if not r["ok"]:
        return r
    if sec not in SECTIONS:
        return {"error": f"Unknown section. Choose from: {', '.join(SECTIONS)}"}
    d = dossier(r["row"]["key"])
    v = (d or {}).get(sec)
    if v is None:
        return {"error": f'No "{sec}" data for {r["row"]["district"]}.'}
    limit = max(1, min(40, int(limit or 12)))
    if isinstance(v, list):
        v = {"total_items": len(v), "items": v[:limit]}
    elif isinstance(v, dict):
        v = {k: ({"total_items": len(x), "items": x[:limit]} if isinstance(x, list) and len(x) > limit else x) for k, x in v.items()}
    return _fit({"district": r["row"]["district"], "state": r["row"]["state"], "section": sec, "data": v})


def timeline(key: str) -> list[dict]:
    """Monthly update counts from the TimescaleDB hypertable."""
    with session() as s:
        rows = s.scalars(select(MonthlyUpdate).where(MonthlyUpdate.district_key == key).order_by(MonthlyUpdate.month))
        return [{"month": m.month.strftime("%Y-%m"), "total": m.total, "bio": m.bio, "demo": m.demo, "bio_5_17": m.bio_5_17, "demo_5_17": m.demo_5_17, "partial": m.partial} for m in rows]


def recommendations(district: str, state: str | None = None) -> dict:
    r = resolve(district, state)
    if not r["ok"]:
        return r
    d = dossier(r["row"]["key"]) or {}
    return _fit({"district": r["row"]["district"], "state": r["row"]["state"], "tier": r["row"].get("tier"), "drivers": r["row"].get("drivers"),
                 "recommendations": d.get("recommendations", []), "mbu_camp_decision": (d.get("child_mbu") or {}).get("camp_decision")})


@cached("index")
def index_rows() -> list[dict]:
    with session() as s:
        return [r.index_row for r in s.scalars(select(District).order_by(District.rank.is_(None), District.rank))]


@cached("national")
def national() -> dict:
    d = mongo()["meta"].find_one({"_id": "national"}) or {}
    d.pop("_id", None)
    return d


def list_recs(key: str) -> list[dict]:
    with session() as s:
        return [{"code": r.code, "title": r.title, "priority": r.priority, "evidence_strength": r.evidence_strength}
                for r in s.scalars(select(Recommendation).where(Recommendation.district_key == key).order_by(Recommendation.priority))]
