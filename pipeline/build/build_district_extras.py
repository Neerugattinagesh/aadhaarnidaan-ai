"""
Adds three things to the district base (read-only on every input), run AFTER build_district_base.py:
  1. enrolment_monthly.csv   - national enrolment master (replaces the 4-state file); exact duplicates removed and counted
  2. pin_monthly.csv + pin_points.csv - PIN-level monthly updates and PIN coordinates (median of school/centre points)
  3. secc_district.csv       - SHRUG/SECC 2011-12 socio-economic context (rural + urban) mapped to current districts through the 2011 census district code
SECC describes 2011 census districts. Districts created later get the PARENT area's numbers, flagged as PARENT_AREA, and mixed districts get none.
"""
import os, re, sys, json, glob, datetime
import numpy as np, pandas as pd
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
from config import PATHS
B = PATHS["build"]; AR = PATHS["update_arrays"]; PK = PATHS["package"]; X = os.environ.get("AN_EXTRA", "/home/claude")
REP = {}
def slug(s): return re.sub(r"[^a-z0-9]+", "-", re.sub(r"\b(the)\b", " ", str(s).lower().replace("&", " and "))).strip("-")
def kk(state, district): return f"{slug(state)}|{slug(district)}"
STATE_FIX = {"andra": "Andhra Pradesh"}
D = pd.read_csv(os.path.join(B, "districts_base.csv")); universe = set(D.district_key)
pin_dk = dict(pd.read_csv(os.path.join(B, "pin_district.csv"), dtype=str)[["pin", "district_key"]].values)
# ---------------------------------------------------------------- 1. enrolment master
E = pd.read_csv(os.environ.get("AN_ENROLMENT_MASTER", os.path.join(X, "x3", "ENROLLMENT_DATA_MASTER.csv")), dtype={"pincode": str, "state": "category", "district": "category", "source_file": "category"}, usecols=["date", "state", "district", "pincode", "age_0_5", "age_5_17", "age_18_greater"])
n0 = len(E); ec = ["age_0_5", "age_5_17", "age_18_greater"]
E["dup"] = E.duplicated(keep="first")
pairs = E[["state", "district"]].drop_duplicates(); pairs["k"] = [kk(STATE_FIX.get(str(a).strip().lower(), a), b) for a, b in zip(pairs.state, pairs.district)]
E = E.merge(pairs, on=["state", "district"], how="left"); E["dk"] = E.k.where(E.k.isin(universe)); by_name = int(E.dk.notna().sum())
m = E.dk.isna(); E.loc[m, "dk"] = E.loc[m, "pincode"].map(pin_dk); by_pin = int(E.dk.notna().sum()) - by_name
E["month"] = pd.to_datetime(E.date, format="%d-%m-%Y").dt.strftime("%Y-%m")
ok = E[~E.dup & E.dk.notna()]
EM = ok.groupby(["dk", "month"])[ec].sum().reset_index().rename(columns={"dk": "district_key", "age_0_5": "enrol_0_5", "age_5_17": "enrol_5_17", "age_18_greater": "enrol_18p"}); EM.to_csv(os.path.join(B, "enrolment_monthly.csv"), index=False)
REP["enrolment"] = {"rows_in": n0, "exact_duplicate_rows_removed": int(E.dup.sum()), "linked_by_names": by_name, "linked_by_pin_fallback": by_pin, "unlinked": int(E.dk.isna().sum()), "districts_with_enrolment": int(EM.district_key.nunique()), "months": [EM.month.min(), EM.month.max()], "state_labels": int(pairs.state.nunique()), "typo_state_labels_fixed": ["Andra -> Andhra Pradesh"]}
tot = EM.groupby("month")[["enrol_0_5", "enrol_5_17", "enrol_18p"]].sum(); tot.to_csv(os.path.join(B, "enrolment_national_monthly.csv")); del E, ok
print("enrolment done", REP["enrolment"], flush=True)
# ---------------------------------------------------------------- 2. PIN x month updates
names = {}; idmaps = {}
for prefix in ("bio", "demo"):
    J = json.load(open(os.path.join(AR, prefix + ".audit.json"))); mp = {}
    for i, (st, di) in enumerate(J["districts"]):
        if not st or "nri" in st.lower() or not di: continue
        k = kk(STATE_FIX.get(st.strip().lower(), st.strip()), di); mp[i] = k
    idmaps[prefix] = mp
parts = []
for prefix in ("bio", "demo"):
    d = np.load(os.path.join(AR, prefix + ".npz")); df = pd.DataFrame({k: d[k] for k in ["date_serial", "district", "pin", "c1", "c2"]})
    df["dup"] = df.duplicated(keep="first"); df = df[(df.date_serial >= 0) & (df.pin >= 100000) & (df.district >= 0) & ~df.dup].copy(); df["dk"] = df.district.map(idmaps[prefix]); df = df[df.dk.notna()]
    mon = {int(v): (pd.Timestamp("1899-12-30") + pd.Timedelta(days=int(v))).strftime("%Y-%m") for v in np.unique(df.date_serial)}; df["month"] = df.date_serial.map(mon); df["n"] = df.c1 + df.c2
    parts.append(df.groupby(["pin", "dk", "month"]).n.sum().rename(prefix).reset_index()); del df
PM = parts[0].merge(parts[1], on=["pin", "dk", "month"], how="outer"); PM["total"] = PM[["bio", "demo"]].sum(axis=1, min_count=1); PM["pin"] = PM.pin.astype(int)
PM.rename(columns={"dk": "district_key"}).to_csv(os.path.join(B, "pin_monthly.csv"), index=False); REP["pin_monthly_rows"] = len(PM); print("pin monthly", len(PM), flush=True)
pts = []
for f in glob.glob(os.path.join(PATHS["v8_states_dir"], "*.json")):
    for c in json.load(open(f))["centres"]:
        if c.get("lat") and c.get("lng"): pts.append((str(c["pin"]), c["lat"], c["lng"]))
for ch in pd.read_csv(os.path.join(PK, "03_Schools/Schools_With_Mandal_Assignment.csv"), usecols=["PINCODE", "LATITUDE", "LONGITUDE", "final_assignment_status"], dtype=str, chunksize=300_000, encoding="utf-8-sig"):
    ch = ch[ch.final_assignment_status.isin(["BOTH_AGREE", "SPATIAL_ONLY", "NAME_ONLY_CONFIDENT"])]; la = pd.to_numeric(ch.LATITUDE, errors="coerce"); lo = pd.to_numeric(ch.LONGITUDE, errors="coerce"); g = la.between(6, 38) & lo.between(68, 98)
    pts += list(zip(ch.PINCODE[g].str.strip(), la[g], lo[g]))
PP = pd.DataFrame(pts, columns=["pin", "lat", "lon"]); PP["pin"] = PP.pin.astype(str).str.replace(r"\.0$", "", regex=True); PP = PP[PP.pin.str.match(r"^[1-9]\d{5}$")]
pp = PP.groupby("pin").agg(lat=("lat", "median"), lon=("lon", "median"), points=("lat", "size")).reset_index(); pp.to_csv(os.path.join(B, "pin_points.csv"), index=False); REP["pins_with_coordinates"] = len(pp); print("pin points", len(pp), flush=True)
cen = []
for f in glob.glob(os.path.join(PATHS["v8_states_dir"], "*.json")):
    d = json.load(open(f))
    for c in d["centres"]: cen.append({"id": c["id"], "operator": c.get("operator"), "village": c.get("village"), "pin": str(c["pin"]), "type": c.get("type"), "lat": c.get("lat"), "lon": c.get("lng"), "state_code": d["code"], "state": d["name"], "district_v8": c.get("district")})
CL = pd.DataFrame(cen); CL["district_key"] = CL.pin.map(pin_dk); nm = [kk(a_, b_) for a_, b_ in zip(CL.state, CL.district_v8)]; CL["district_key"] = CL.district_key.fillna(pd.Series([n if n in universe else None for n in nm], index=CL.index))
CL.to_csv(os.path.join(B, "centres_linked.csv"), index=False); REP["centres_linked"] = int(CL.district_key.notna().sum()); REP["centres_total"] = len(CL)
# ---------------------------------------------------------------- 3. SECC context
xw = pd.read_csv(os.path.join(B, "village_district_xwalk.csv"), dtype={"cd": str}).rename(columns={"dk": "district_key"}); xw["state"] = xw.cd.str[:2]; xw["dist"] = xw.cd.str[3:6]
top = xw.sort_values("villages", ascending=False).drop_duplicates("district_key").set_index("district_key"); tot_dk = xw.groupby("district_key").villages.sum(); tot_cd = xw.groupby("cd").villages.sum()
share_in_dk = (top.villages / tot_dk.reindex(top.index)); split = (top.villages / top.cd.map(tot_cd))
R = pd.read_csv(os.path.join(X, "x1", "secc_rural_pc11dist.csv"), dtype={"pc11_state_id": str, "pc11_district_id": str}); U = pd.read_csv(os.path.join(X, "x2", "secc_urban_pc11dist.csv"), dtype={"pc11_state_id": str, "pc11_district_id": str})
R["cd"] = R.pc11_state_id.str.zfill(2) + "-" + R.pc11_district_id.str.zfill(3); U["cd"] = U.pc11_state_id.str.zfill(2) + "-" + U.pc11_district_id.str.zfill(3); R = R.set_index("cd"); U = U.set_index("cd")
age = lambda df, lo, hi: sum(df[c] for c in df.columns if re.match(r"age_(\d+)_(\d+|above)_[mf]$", c) and c.split("_")[1] in lo)
def feat(cd):
    r = R.loc[cd] if cd in R.index else None; u = U.loc[cd] if cd in U.index else None; o = {}
    pops = [x.tot_p for x in (r, u) if x is not None and pd.notna(x.tot_p)]; P = float(sum(pops))
    if P <= 0: return o
    def cnt(col): return float(sum(x[col] for x in (r, u) if x is not None and col in x.index and pd.notna(x[col])))
    def wshare(col): 
        n = sum(x[col] * x.tot_p for x in (r, u) if x is not None and col in x.index and pd.notna(x[col]) and pd.notna(x.tot_p)); d = sum(x.tot_p for x in (r, u) if x is not None and col in x.index and pd.notna(x[col]) and pd.notna(x.tot_p)); return float(n / d) if d else None
    o["secc_population"] = P; o["secc_urban_share"] = float(u.tot_p / P) if u is not None and pd.notna(u.tot_p) else 0.0
    o["secc_children_0_6_share"] = cnt("p_06") / P
    c115 = sum(cnt(c) for c in ["age_1_5_m", "age_1_5_f", "age_6_10_m", "age_6_10_f", "age_11_15_m", "age_11_15_f"]); o["secc_children_1_15_share"] = c115 / P
    o["secc_sc_share"] = (cnt("sc_m") + cnt("sc_f")) / P; o["secc_st_share"] = (cnt("st_m") + cnt("st_f")) / P
    for k, c in {"secc_any_education_share": "ed_some_share", "secc_graduate_share": "ed_grad_share", "secc_solid_wall_share": "wall_mat_solid_share"}.items(): o[k] = wshare(c)
    o["secc_households"] = cnt("secc_hh"); return o
rows = []
for dk in D.district_key:
    if dk not in top.index: continue
    t = top.loc[dk]; cd = t.cd; sh = float(share_in_dk[dk]); sp = float(split[dk]); rel = "DIRECT" if (sh >= 0.8 and sp >= 0.8) else ("PARENT_AREA" if sh >= 0.8 else "MIXED_NOT_USED")
    rec = {"district_key": dk, "secc_parent_census_district": cd, "secc_parent_villages_share": round(sh, 3), "secc_parent_split_share": round(sp, 3), "secc_reliability": rel}
    if rel != "MIXED_NOT_USED": rec.update({k: (None if v is None else round(v, 4) if abs(v) < 10 else round(v, 1)) for k, v in feat(cd).items()})
    rows.append(rec)
S = pd.DataFrame(rows); S.to_csv(os.path.join(B, "secc_district.csv"), index=False)
REP["secc"] = {"districts": int(len(S)), "by_reliability": S.secc_reliability.value_counts().to_dict(), "rural_districts_in_file": int(len(R)), "urban_districts_in_file": int(len(U)), "reference_period": "SECC 2011-12, mapped by 2011 census district codes", "licence": "CC BY-NC-SA 4.0 (Development Data Lab SHRUG v2.2)"}
print(json.dumps(REP["secc"]), flush=True)
REP["built_utc"] = datetime.datetime.utcnow().isoformat(timespec="seconds") + "Z"; json.dump(REP, open(os.path.join(B, "extras_report.json"), "w"), indent=1, default=str)
