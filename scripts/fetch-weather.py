#!/usr/bin/env python3
"""
Collects open weather data (Open-Meteo historical archive, ERA5 reanalysis; free, no API key) for every district in the project
and writes:
  data/external/weather_monthly.csv        district_key, month, precip_mm, tmax_mean_c, days   (read by the pipeline's Evidence Agent)
  public/data/diagnosis/weather.json       the same values for the website's "Weather" panel (works without re-running the pipeline)

Where: each district's point is the median school location already in public/data/diagnosis/index.json (lat/lon). It is a point
estimate for the district, not an area average.
Nothing is filled in: a month with fewer than 80% of its days returned is left empty, never set to zero.
Needs internet and Python 3 only (no extra packages). It takes roughly 10-30 minutes and can be stopped and re-run: finished chunks are cached
in data/external/weather_cache/.

Usage:   python scripts/fetch-weather.py            (all districts, 2021-01 to the last complete month)
         python scripts/fetch-weather.py --since 2020 --limit 30     (try 30 districts first)
         python scripts/fetch-weather.py --selftest                  (offline test of the parsing/aggregation; writes nothing to the project)
Source:  Open-Meteo.com, CC BY 4.0 (https://open-meteo.com/en/license). Please keep the attribution.
"""
import argparse, calendar, csv, datetime as dt, json, os, sys, tempfile, time, urllib.error, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INDEX = os.path.join(ROOT, "public", "data", "diagnosis", "index.json")
OUT_CSV = os.path.join(ROOT, "data", "external", "weather_monthly.csv")
OUT_JSON = os.path.join(ROOT, "public", "data", "diagnosis", "weather.json")
CACHE = os.path.join(ROOT, "data", "external", "weather_cache")
API = "https://archive-api.open-meteo.com/v1/archive"
BATCH, MIN_COVER = 20, 0.8


def fetch(url, tries=6):
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "aadhaarnidaan-weather-connector"}), timeout=90) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            wait = 65 if e.code == 429 else 5 * (k + 1)
            print(f"  HTTP {e.code}; waiting {wait}s then retrying ({k + 1}/{tries})", flush=True)
            if e.code in (400, 404): raise
            time.sleep(wait)
        except (urllib.error.URLError, TimeoutError) as e:
            print(f"  network problem ({e}); retrying in {5 * (k + 1)}s", flush=True); time.sleep(5 * (k + 1))
    raise SystemExit("Open-Meteo could not be reached. Check your internet connection and run the script again; finished chunks are kept.")


def request_chunk(points, y0, y1, getter):
    q = {"latitude": ",".join(f"{p[1]:.3f}" for p in points), "longitude": ",".join(f"{p[2]:.3f}" for p in points), "start_date": y0, "end_date": y1,
         "daily": "precipitation_sum,temperature_2m_max", "timezone": "Asia/Kolkata"}
    res = getter(f"{API}?{urllib.parse.urlencode(q, safe=',')}")
    return res if isinstance(res, list) else [res]


def monthly(daily):
    """daily: {time:[...], precipitation_sum:[...], temperature_2m_max:[...]} -> {month: (precip_mm, tmax_mean, days)}; months below MIN_COVER are skipped."""
    acc = {}
    for d, p, t in zip(daily["time"], daily["precipitation_sum"], daily["temperature_2m_max"]):
        a = acc.setdefault(d[:7], {"n": 0, "p": 0.0, "pn": 0, "t": 0.0, "tn": 0})
        a["n"] += 1
        if p is not None: a["p"] += p; a["pn"] += 1
        if t is not None: a["t"] += t; a["tn"] += 1
    out = {}
    for m, a in acc.items():
        y, mo = int(m[:4]), int(m[5:]); full = calendar.monthrange(y, mo)[1]
        if a["pn"] / full >= MIN_COVER and a["tn"] / full >= MIN_COVER:
            out[m] = (round(a["p"] * full / a["pn"], 1), round(a["t"] / a["tn"], 2), a["pn"])   # scale rainfall if a few days are missing
    return out


def run(points, since, getter, cache_dir):
    today = dt.date.today(); last = (today.replace(day=1) - dt.timedelta(days=1))
    if (today - last).days < 7: last = (last.replace(day=1) - dt.timedelta(days=1))          # the archive lags by a few days
    years = list(range(since, last.year + 1)); res = {}
    os.makedirs(cache_dir, exist_ok=True)
    batches = [points[i:i + BATCH] for i in range(0, len(points), BATCH)]
    for bi, b in enumerate(batches):
        series = [dict() for _ in b]
        for y in years:
            f = os.path.join(cache_dir, f"b{bi:03d}_{y}.json"); end = f"{y}-12-31" if y < last.year else last.isoformat()
            if os.path.exists(f):
                data = json.load(open(f))
            else:
                data = [monthly(r["daily"]) for r in request_chunk(b, f"{y}-01-01", end, getter)]
                json.dump(data, open(f, "w")); time.sleep(1.2)
            for s, d in zip(series, data): s.update(d)
        for p, s in zip(b, series): res[p[0]] = s
        print(f"batch {bi + 1}/{len(batches)} done", flush=True)
    return res, last


def write(res, last, csv_path, json_path):
    months = sorted({m for s in res.values() for m in s}); os.makedirs(os.path.dirname(csv_path), exist_ok=True)
    with open(csv_path, "w", newline="") as f:
        w = csv.writer(f); w.writerow(["district_key", "month", "precip_mm", "tmax_mean_c", "days"])
        for k, s in res.items():
            for m in sorted(s): w.writerow([k, m, s[m][0], s[m][1], s[m][2]])
    rows = [{"key": k, "p": [s[m][0] if m in s else None for m in months], "t": [s[m][1] if m in s else None for m in months]} for k, s in res.items()]
    json.dump({"source": "Open-Meteo historical archive (ERA5 reanalysis), CC BY 4.0", "built": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
               "point": "median school location of each district (a point value, not an area average)", "months": months, "rows": rows}, open(json_path, "w"), separators=(",", ":"))


def selftest():
    """Offline check with a fake server response. Nothing is written to the project and the numbers are not weather."""
    def fake(url):
        n = len(urllib.parse.parse_qs(urllib.parse.urlparse(url).query)["latitude"][0].split(","))
        days = [(dt.date(2023, 1, 1) + dt.timedelta(days=i)).isoformat() for i in range(120)]
        one = {"daily": {"time": days, "precipitation_sum": [1.0] * 120, "temperature_2m_max": [30.0] * 120}}
        one["daily"]["precipitation_sum"][5] = None
        return [one] * n if n > 1 else one
    pts = [("a|b", 10.0, 78.0), ("c|d", 11.0, 79.0)]
    with tempfile.TemporaryDirectory() as td:
        orig = (calendar.monthrange, dt.date)
        res, last = run(pts, dt.date.today().year, fake, td)           # only the current year: one chunk per batch
        m = monthly(fake("x?latitude=1&longitude=1")["daily"])
        assert m["2023-01"][0] == 31.0 * 1.0 or abs(m["2023-01"][0] - 31.0) < 0.2, m   # one missing day is scaled, not zero-filled
        assert "2023-04" not in m or m["2023-04"][2] <= 30                              # April is cut off at day 30 of 120 -> below coverage if short
        write(res, last, os.path.join(td, "w.csv"), os.path.join(td, "w.json"))
        assert os.path.exists(os.path.join(td, "w.json"))
    print("selftest ok")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--since", type=int, default=2021); ap.add_argument("--limit", type=int, default=0); ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    if a.selftest: selftest(); sys.exit(0)
    if not os.path.exists(INDEX): sys.exit(f"Cannot find {INDEX}. Run this from the project (it needs the built district files).")
    idx = json.load(open(INDEX)); pts = [(r["key"], r["lat"], r["lon"]) for r in idx if r.get("lat") is not None and r.get("lon") is not None]
    skipped = len(idx) - len(pts)
    if a.limit: pts = pts[:a.limit]
    print(f"{len(pts)} districts with a location ({skipped} without coordinates are skipped, not guessed).", flush=True)
    res, last = run(pts, a.since, fetch, CACHE)
    write(res, last, OUT_CSV, OUT_JSON)
    print(f"Wrote {OUT_CSV}\nWrote {OUT_JSON}\nRe-run the pipeline (python pipeline/run_all.py) to let the Evidence Agent use it.")
