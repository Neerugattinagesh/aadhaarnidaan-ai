"""Village -> PIN -> Aadhaar access data for the village camp check.

Inputs (all already in the project, plus one public file):
  data/external/india_post_pincode_directory.csv  India Post "All India Pincode Directory" (data.gov.in, GODL-India),
                                                  one row per post office; branch offices (BO) are usually villages.
  pipeline/build/centres_linked.csv               listed Aadhaar centres with coordinates and service type
  pipeline/build/school_camp_candidates.csv       large schools 5 km or more from a centre
  public/data/diagnosis/districts/*.json          per-PIN activity rows (same figures as the district page)
  public/data/diagnosis/index.json                district names
  pipeline/build/pin_district.csv                 PIN -> district key

Outputs:
  public/data/villages/search/<a-z|other>.json    [name, pin, district, state, office type] for the search box
  public/data/villages/pins/<first 3 digits>.json per PIN: activity, centres, far schools, and every village in it
                                                  with straight-line distance to the nearest listed centres
  public/data/villages/report.json                build counts and coordinate checks

Needs:  pip install pandas numpy scipy
Run:    python pipeline/build/build_villages.py        (about 1-3 minutes)
"""
import glob, json, math, os, re, sys, time
import numpy as np, pandas as pd
from scipy.spatial import cKDTree

HERE = os.path.dirname(os.path.abspath(__file__)); PROJECT = os.path.normpath(os.path.join(HERE, "..", ".."))
P = lambda *a: os.path.join(PROJECT, *a)
PO_CSV = os.environ.get("AN_PINCODE_DIRECTORY", P("data", "external", "india_post_pincode_directory.csv"))
OUT = P("public", "data", "villages")
R = 6371.0088
ENROL_TYPES = {"Enrolment (excl. 18+) + updates", "Enrolment (all ages) + updates"}
T0 = time.time()
def log(m): print(f"[{time.time() - T0:5.0f}s] {m}", flush=True)

def xyz(lat, lon):
    la, lo = np.radians(lat), np.radians(lon)
    return np.c_[np.cos(la) * np.cos(lo), np.cos(la) * np.sin(lo), np.sin(la)]
def chord_to_km(c): return 2 * R * np.arcsin(np.clip(c / 2, 0, 1))
def km_to_chord(k): return 2 * math.sin(k / (2 * R))
def haversine(a1, o1, a2, o2):
    a1, o1, a2, o2 = (np.radians(np.asarray(x, dtype=float)) for x in (a1, o1, a2, o2))
    h = np.sin((a2 - a1) / 2) ** 2 + np.cos(a1) * np.cos(a2) * np.sin((o2 - o1) / 2) ** 2
    return 2 * R * np.arcsin(np.sqrt(h))

SUFFIX = re.compile(r"\s+(B\.?\s?O|S\.?\s?O|H\.?\s?O|P\.?\s?O)\.?$", re.I)
def clean_name(s): return re.sub(r"\s+", " ", SUFFIX.sub("", str(s).strip())).strip()
def title(s):
    s = str(s)
    return " ".join(w.capitalize() if (w.isupper() or w.islower()) else w for w in s.split()) if s and s != "nan" else ""

def main():
    if not os.path.exists(PO_CSV):
        sys.exit(f"Missing {PO_CSV}.\nDownload https://raw.githubusercontent.com/dropdevrahul/pincodes-india/main/pincode.csv "
                 "(a copy of data.gov.in's All India Pincode Directory) and save it there.")
    po = pd.read_csv(PO_CSV, dtype=str, low_memory=False)
    po["pin"] = po["Pincode"].str.strip(); po = po[po.pin.str.fullmatch(r"\d{6}", na=False)].copy()
    po["name"] = po["OfficeName"].map(clean_name)
    po["lat"] = pd.to_numeric(po["Latitude"], errors="coerce"); po["lon"] = pd.to_numeric(po["Longitude"], errors="coerce")
    bad = ~po.lat.between(6, 37.6) | ~po.lon.between(68, 97.6); po.loc[bad, ["lat", "lon"]] = np.nan
    po = po.drop_duplicates(["pin", "name"]).reset_index(drop=True)
    log(f"{len(po):,} post offices in {po.pin.nunique():,} PINs")

    # Coordinate check: compare each office with the median of the offices in its PIN.
    med = po.groupby("pin")[["lat", "lon"]].median().rename(columns={"lat": "mlat", "lon": "mlon"}); po = po.join(med, on="pin")
    d_med = haversine(po.lat, po.lon, po.mlat, po.mlon); n_in_pin = po.groupby("pin").pin.transform("size").values
    coord = np.where(po.lat.isna(), np.where(po.mlat.notna(), "PIN", "NONE"), np.where((n_in_pin >= 3) & (d_med > 40), "SUSPECT", "OK"))
    po["coord"] = coord
    shared = po.duplicated(["pin", "lat", "lon"], keep=False) & po.lat.notna() & (po.coord == "OK")
    po.loc[shared, "coord"] = "SHARED"   # same point as another office in the PIN: probably geocoded to the PIN, not the village
    swap = po.coord.isin(["PIN", "SUSPECT"])
    po.loc[swap, "lat"] = po.loc[swap, "mlat"]; po.loc[swap, "lon"] = po.loc[swap, "mlon"]

    c = pd.read_csv(P("pipeline", "build", "centres_linked.csv"), dtype={"pin": str}).dropna(subset=["lat", "lon"]).reset_index(drop=True)
    c["enrol"] = c.type.isin(ENROL_TYPES)
    ce = c[c.enrol].reset_index(drop=True)
    t_all = cKDTree(xyz(c.lat.values, c.lon.values)); t_en = cKDTree(xyz(ce.lat.values, ce.lon.values))
    has = po.lat.notna().values; V = xyz(po.lat.values[has], po.lon.values[has])
    da, ia = t_all.query(V, k=3); de, ie = t_en.query(V, k=1)
    n5 = t_all.query_ball_point(V, km_to_chord(5), return_length=True)
    n10 = t_all.query_ball_point(V, km_to_chord(10), return_length=True)
    ne10 = t_en.query_ball_point(V, km_to_chord(10), return_length=True)
    log(f"distances done for {has.sum():,} offices against {len(c):,} centres ({len(ce):,} do enrolment)")

    def table(df): return [{"name": title(o), "place": title(v), "pin": str(p_), "type": t} for o, v, p_, t in zip(df.operator, df.village, df.pin, df.type)]
    CA, CE = table(c), table(ce); KA, KE = chord_to_km(da), chord_to_km(de)
    near = [None] * len(po)
    for j, i in enumerate(np.flatnonzero(has)):
        near[i] = {"near": [{**CA[ia[j, k]], "km": round(float(KA[j, k]), 1)} for k in range(3)],
                   "enrol": {**CE[ie[j]], "km": round(float(KE[j]), 1)}, "c5": int(n5[j]), "c10": int(n10[j]), "e10": int(ne10[j])}

    # PIN facts from the district dossiers (same numbers the district page shows).
    pin_rows, nat = {}, None
    for f in glob.glob(P("public", "data", "diagnosis", "districts", "*.json")):
        with open(f, encoding="utf-8") as fh: d = json.load(fh)
        pc = d.get("pincodes") or {}; nat = pc.get("national_change_pct", nat)
        for r in pc.get("rows") or []:
            if r["pin"] not in pin_rows or (r.get("vol12") or 0) > (pin_rows[r["pin"]].get("vol12") or 0):
                pin_rows[r["pin"]] = {**r, "key": d["key"], "months": pc.get("months")}
    with open(P("public", "data", "diagnosis", "index.json"), encoding="utf-8") as fh: idx = {r["key"]: r for r in json.load(fh)}
    pdist = pd.read_csv(P("pipeline", "build", "pin_district.csv"), dtype={"pin": str}).sort_values("share", ascending=False).drop_duplicates("pin")
    PD = {p_: (k, float(s), int(nd)) for p_, k, s, nd in zip(pdist.pin, pdist.district_key, pdist.share, pdist.n_districts)}
    sch = pd.read_csv(P("pipeline", "build", "school_camp_candidates.csv"), dtype={"pin": str})
    SCH = {k: [{"school": title(a), "students": int(b), "km": round(float(cc), 1)} for a, b, cc in zip(v.school_name, v.students, v.km_to_nearest_centre)]
           for k, v in sch.sort_values("students", ascending=False).groupby("pin")}
    CEN = {k: (int(n_), int(e_)) for k, n_, e_ in c.groupby("pin").agg(n=("id", "size"), e=("enrol", "sum")).itertuples()}
    log(f"{len(pin_rows):,} PINs with activity rows; {len(SCH):,} PINs with far schools")

    os.makedirs(os.path.join(OUT, "pins"), exist_ok=True); os.makedirs(os.path.join(OUT, "search"), exist_ok=True)
    shards, search = {}, {}
    names, otypes, lats, lons, coords, states, dists = (po[k].tolist() for k in ("name", "OfficeType", "lat", "lon", "coord", "StateName", "District"))
    for pin, ix in po.groupby("pin").indices.items():
        pr = pin_rows.get(pin); pdx = PD.get(pin)
        key = pr["key"] if pr else (pdx[0] if pdx else None); ir = idx.get(key) if key else None
        sl = SCH.get(pin, []); cn = CEN.get(pin, (0, 0))
        rec = {"pin": pin, "key": key, "district": ir["district"] if ir else None, "state": ir["state"] if ir else title(states[ix[0]]),
               "post_district": title(dists[ix[0]]), "n_districts": pdx[2] if pdx else None, "share_main_district": pdx[1] if pdx else None,
               "centres": cn[0], "enrol_centres": cn[1],
               "activity": None if not pr else {k: pr.get(k) for k in ("series", "last", "trailing_3m_mean", "change_pct", "status", "vol12", "months")},
               "national_change_pct": nat, "far_schools": sl[:6], "far_schools_n": len(sl), "far_students": int(sum(s["students"] for s in sl)), "villages": []}
        for i in ix:
            la, lo = lats[i], lons[i]
            v = {"name": title(names[i]), "type": otypes[i], "lat": None if la != la else round(float(la), 5), "lon": None if lo != lo else round(float(lo), 5), "coord": coords[i]}
            if near[i]: v.update(near[i])
            rec["villages"].append(v)
            nm = v["name"]; L = nm[0].lower() if nm and nm[0].isascii() and nm[0].isalpha() else "other"
            search.setdefault(L, []).append([nm, pin, rec["district"] or rec["post_district"], rec["state"], otypes[i]])
        shards.setdefault(pin[:3], {})[pin] = rec
    for k, v in shards.items():
        with open(os.path.join(OUT, "pins", f"{k}.json"), "w", encoding="utf-8") as fh: json.dump(v, fh, separators=(",", ":"), ensure_ascii=False)
    for k, v in search.items():
        with open(os.path.join(OUT, "search", f"{k}.json"), "w", encoding="utf-8") as fh: json.dump(sorted(v), fh, separators=(",", ":"), ensure_ascii=False)
    rep = {"source": "India Post, All India Pincode Directory (data.gov.in, GODL-India)", "built_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
           "offices": int(len(po)), "pins": int(po.pin.nunique()), "coord": {k: int(v) for k, v in po.coord.value_counts().items()},
           "pins_without_activity_rows": int(sum(1 for p_ in shards_pins(shards) if p_ not in pin_rows)),
           "centres": int(len(c)), "enrolment_centres": int(len(ce)), "search_shards": sorted(search), "pin_shards": len(shards)}
    with open(os.path.join(OUT, "report.json"), "w") as fh: json.dump(rep, fh, indent=1)
    log("done"); print(json.dumps(rep, indent=1))

def shards_pins(shards):
    for v in shards.values(): yield from v

if __name__ == "__main__": main()
