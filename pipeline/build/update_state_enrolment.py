"""Refresh one state's new-enrolment figures from a newer UIDAI enrolment CSV, without re-running the whole pipeline.

The CSV is the UIDAI daily enrolment export (data.gov.in): date, state, district, pincode, age_0_5, age_5_17, age_18_greater.

What it updates for that state's districts (everything else stays as built):
  pipeline/build/enrolment_monthly.csv                  monthly rows for the state
  public/data/diagnosis/districts/<state>__*.json      timeline enrolment fields; enrolment_review totals and rates
                                                        (last 12 complete months); Aadhaar holders estimate
  public/data/diagnosis/index.json                     holders_formula, enrol_per_1000
Months after the project's last month (pipeline/config.py PARTIAL_MONTHS) are left out so every state covers the same period.
Exact duplicate rows are removed, as in the main pipeline. A .bak copy is kept of every file the first time it is changed.

Usage:  python pipeline/build/update_state_enrolment.py "C:/Users/me/Downloads/file.csv" "Tamil Nadu"     (add --dry-run to only report)
"""
import json, os, re, shutil, sys
import numpy as np, pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__)); PROJECT = os.path.normpath(os.path.join(HERE, "..", ".."))
P = lambda *a: os.path.join(PROJECT, *a)
sys.path.insert(0, os.path.join(PROJECT, "pipeline")); from config import PARTIAL_MONTHS
args = [a for a in sys.argv[1:] if not a.startswith("--")]; DRY = "--dry-run" in sys.argv
if len(args) < 2: sys.exit(__doc__)
CSV, STATE = args[0], args[1]
slug = lambda s: re.sub(r"[^a-z0-9]+", "-", str(s).lower().replace("&", " and ")).strip("-")
ALIAS = {"kancheepuram": "kanchipuram", "thoothukkudi": "thoothukudi", "tuticorin": "thoothukudi", "villupuram": "viluppuram", "the-nilgiris": "nilgiris",
         "kanyakumari": "kanniyakumari", "tirupathur": "tirupattur", "sivaganga": "sivagangai", "tiruvallur": "thiruvallur", "tiruvarur": "thiruvarur"}

def backup(p):
    if not DRY and not os.path.exists(p + ".bak"): shutil.copy(p, p + ".bak")

E = pd.read_csv(CSV, dtype=str, encoding="utf-8-sig")
need = {"date", "state", "district", "pincode", "age_0_5", "age_5_17", "age_18_greater"}
if not need.issubset(E.columns): sys.exit(f"Unexpected columns {list(E.columns)}; need {sorted(need)}")
E = E[E.state.str.strip().str.lower() == STATE.lower()]
rows_in = len(E); dup = E.duplicated(); E = E[~dup].copy()
ec = ["age_0_5", "age_5_17", "age_18_greater"]
for c in ec: E[c] = pd.to_numeric(E[c], errors="coerce").fillna(0)
E["month"] = pd.to_datetime(E.date, format="%d-%m-%Y", errors="coerce").dt.strftime("%Y-%m")
bad_dates = int(E.month.isna().sum()); E = E.dropna(subset=["month"])
last_month = max(PARTIAL_MONTHS) if PARTIAL_MONTHS else E.month.max()
dropped_after = int((E.month > last_month).sum()); E = E[E.month <= last_month]

idx = json.load(open(P("public", "data", "diagnosis", "index.json"), encoding="utf-8"))
keys = {r["key"].split("|")[1]: r["key"] for r in idx if r["state"].lower() == STATE.lower()}
def to_key(d):
    s = slug(d)
    if s in keys: return keys[s]
    s = ALIAS.get(s, s)
    if s in keys: return keys[s]
    for k in keys:  # tolerate small spelling differences
        if k.replace("-", "") == s.replace("-", ""): return keys[k]
    return None
names = E.district.str.strip().unique(); m = {d: to_key(d) for d in names}
unmatched = [d for d, k in m.items() if not k]
E["dk"] = E.district.str.strip().map(m)
um_rows = int(E.dk.isna().sum()); E = E.dropna(subset=["dk"])
EM = E.groupby(["dk", "month"])[ec].sum().reset_index()
print(f"{STATE}: {rows_in:,} rows, {int(dup.sum()):,} exact duplicates removed, {bad_dates} bad dates, {dropped_after:,} rows after {last_month} left out")
print(f"Districts: {len(names)} in file, {len(names) - len(unmatched)} matched to {len(keys)} project districts" + (f"; NOT matched: {unmatched} ({um_rows:,} rows)" if unmatched else ""))

# 1. enrolment_monthly.csv
emp = P("pipeline", "build", "enrolment_monthly.csv"); old = pd.read_csv(emp)
st_old = old[old.district_key.isin(keys.values())]
new_rows = EM.rename(columns={"dk": "district_key", "age_0_5": "enrol_0_5", "age_5_17": "enrol_5_17", "age_18_greater": "enrol_18p"})
cmp = st_old.groupby("month")[["enrol_0_5", "enrol_5_17", "enrol_18p"]].sum().sum(axis=1).rename("before").to_frame().join(new_rows.groupby("month")[["enrol_0_5", "enrol_5_17", "enrol_18p"]].sum().sum(axis=1).rename("after"), how="outer").fillna(0).astype(int)
print("\nState total by month (before -> after):\n" + cmp.to_string())
if not DRY:
    backup(emp); pd.concat([old[~old.district_key.isin(keys.values())], new_rows]).sort_values(["district_key", "month"]).to_csv(emp, index=False)

# 2. dossiers + index
by = {(r.dk, r.month): r for r in EM.itertuples()}
all_months = sorted(EM.month.unique()); complete = [x for x in all_months if x not in PARTIAL_MONTHS]; win = complete[-12:]
per1000_all = sorted(r["enrol_per_1000"] for r in idx if isinstance(r.get("enrol_per_1000"), (int, float)))
changed = 0
for r in idx:
    if r["key"] not in keys.values(): continue
    f = P("public", "data", "diagnosis", "districts", r["key"].replace("|", "__") + ".json")
    d = json.load(open(f, encoding="utf-8"))
    for t in d.get("timeline", []):
        e = by.get((r["key"], t["month"]))
        t["enrol_0_5"], t["enrol_5_17"], t["enrol_18p"] = (float(e.age_0_5), float(e.age_5_17), float(e.age_18_greater)) if e else (0.0, 0.0, 0.0)
    sub = EM[(EM.dk == r["key"]) & EM.month.isin(win)][ec].sum(); tot = float(sub.sum())
    er = d.get("enrolment_review") or {}
    if er:
        er["enrolments"] = {"total": tot, "age_0_5": float(sub.age_0_5), "age_5_17": float(sub.age_5_17), "age_18_plus": float(sub.age_18_greater)}
        p1 = er.get("per_1000") or {}
        pop = d.get("population", {}).get("estimated_2025_population"); a6 = d.get("population", {}).get("estimated_2025_age_0_6")
        if p1.get("total_per_1000_estimated_population") is not None and pop:
            old_t, old_a = p1["total_per_1000_estimated_population"], p1.get("age_18_plus_per_1000_estimated_population")
            med_t = old_t / p1["total_vs_india_median"] if p1.get("total_vs_india_median") else None
            med_a = old_a / p1["adult_vs_india_median"] if p1.get("adult_vs_india_median") and old_a else None
            p1["total_per_1000_estimated_population"] = tot / pop * 1000
            p1["age_18_plus_per_1000_estimated_population"] = float(sub.age_18_greater) / pop * 1000
            if a6: p1["age_0_5_per_1000_estimated_age_0_6"] = float(sub.age_0_5) / a6 * 1000
            if med_t: p1["total_vs_india_median"] = p1["total_per_1000_estimated_population"] / med_t
            if med_a: p1["adult_vs_india_median"] = p1["age_18_plus_per_1000_estimated_population"] / med_a
            if per1000_all: p1["percentile_among_districts"] = float(np.searchsorted(per1000_all, p1["total_per_1000_estimated_population"]) / len(per1000_all) * 100)
            r["enrol_per_1000"] = p1["total_per_1000_estimated_population"]
        er["window"] = f"last 12 complete months ({win[0]} to {win[-1]})"
        er["source_note"] = f"Refreshed from a newer UIDAI enrolment file for {STATE}; review level kept from the full pipeline run."
    hf = d.get("population", {}).get("holders_formula")
    if hf and hf.get("available"):
        s2 = EM[EM.dk == r["key"]][ec].sum(); nt = float(s2.sum())
        hf.update({"new_enrolments_total": nt, "new_enrolments_by_age": {"age_0_5": float(s2.age_0_5), "age_5_17": float(s2.age_5_17), "age_18_plus": float(s2.age_18_greater)},
                   "estimated_holders": (hf.get("population_2025_estimate") or 0) + nt,
                   "enrolment_period": f"{all_months[0]} to {all_months[-1]}, exact duplicate rows removed (refreshed for {STATE} from a newer UIDAI file)"})
        r["holders_formula"] = hf["estimated_holders"]
    if d.get("enrolment"): d["enrolment"]["note"] = f"UIDAI new-enrolment data, {all_months[0]} to {all_months[-1]}, exact duplicate rows removed; refreshed for {STATE} from a newer file."
    if not DRY:
        backup(f); json.dump(d, open(f, "w", encoding="utf-8"), separators=(",", ":"), ensure_ascii=False)
    changed += 1
if not DRY:
    ip = P("public", "data", "diagnosis", "index.json"); backup(ip); json.dump(idx, open(ip, "w", encoding="utf-8"), separators=(",", ":"), ensure_ascii=False)
if not DRY:  # remembered so pipeline/run_all.py re-applies it after every rebuild
    rp = P("pipeline", "build", "enrolment_refreshes.json"); reg = json.load(open(rp)) if os.path.exists(rp) else {}
    reg[STATE] = os.path.abspath(CSV); json.dump(reg, open(rp, "w"), indent=1)
print(f"\n{'Would update' if DRY else 'Updated'} {changed} district files, the index and enrolment_monthly.csv. Window for the 12-month review: {win[0]} to {win[-1]}.")
