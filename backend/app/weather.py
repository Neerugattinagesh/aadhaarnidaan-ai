import time
from datetime import date, timedelta

import httpx

from .db import District, session
from .stores import clear_cache, mongo


def refresh(limit: int | None = None, batch: int = 20) -> dict:
    end = date.today().replace(day=1) - timedelta(days=1)  # last day of previous month
    start = end.replace(day=1)
    with session() as s:
        pts = [(d.key, d.lat, d.lon) for d in s.query(District).filter(District.lat.isnot(None)).all()]
    pts = pts[:limit] if limit else pts
    col, done = mongo()["weather_latest"], 0
    for i in range(0, len(pts), batch):
        chunk = pts[i:i + batch]
        r = httpx.get("https://archive-api.open-meteo.com/v1/archive", timeout=60, params={
            "latitude": ",".join(str(p[1]) for p in chunk), "longitude": ",".join(str(p[2]) for p in chunk),
            "start_date": start.isoformat(), "end_date": end.isoformat(), "daily": "precipitation_sum,temperature_2m_mean", "timezone": "Asia/Kolkata"})
        r.raise_for_status()
        data = r.json()
        data = data if isinstance(data, list) else [data]
        for (key, _, _), d in zip(chunk, data):
            p = [x for x in d["daily"]["precipitation_sum"] if x is not None]
            t = [x for x in d["daily"]["temperature_2m_mean"] if x is not None]
            col.replace_one({"_id": f"{key}|{start:%Y-%m}"}, {"_id": f"{key}|{start:%Y-%m}", "key": key, "month": f"{start:%Y-%m}",
                              "precip_mm": round(sum(p), 1) if p else None, "temp_c": round(sum(t) / len(t), 2) if t else None,
                              "source": "Open-Meteo ERA5 reanalysis (point near the district median school)"}, upsert=True)
            done += 1
        time.sleep(1.5)  # stay well under the free rate limit
    clear_cache()
    return {"month": f"{start:%Y-%m}", "districts": done}
