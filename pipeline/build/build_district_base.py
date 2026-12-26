"""
Builds the district-level base tables from the integrated data (read-only on every input).
District = (state, district) exactly as recorded in the UIDAI update records (783 clean pairs).  Links:
  villages  -> district by current village names (LGD-style), then mandal-modal district, then PIN dominant district
  PINs      -> dominant district by number of UIDAI rows
  centres   -> PIN dominant district, then the centre's own names
  schools   -> school's own names, then mandal-modal district, then PIN
  Ookla     -> tile's mandal (point-in-polygon) -> mandal-modal district
Nothing is imputed; every link method is counted in build_report.json.
"""
import os, re, sys, json, glob, sqlite3, difflib, datetime
import numpy as np, pandas as pd
from scipy.spatial import cKDTree
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
from config import PATHS, PARTIAL_MONTHS, TRUNCATED_STATES, THRESHOLDS
B = PATHS["build"]; os.makedirs(B, exist_ok=True); AR = PATHS["update_arrays"]; PK = PATHS["package"]; REP = {}
def slug(s): return re.sub(r"[^a-z0-9]+", "-", re.sub(r"\b(the)\b", " ", str(s).lower().replace("&", " and "))).strip("-")
def kk(state, district): return f"{slug(state)}|{slug(district)}"
STATE_FIX = {"andra": "Andhra Pradesh"}
# ------------------------------------------------------------------ 1. district universe from the update workbooks
names = {}; idmaps = {}
for prefix in ("bio", "demo"):
    J = json.load(open(os.path.join(AR, prefix + ".audit.json"))); m = {}
    for i, (st, di) in enumerate(J["districts"]):
        if not st or "nri" in st.lower() or not di: continue
        st2 = STATE_FIX.get(st.strip().lower(), st.strip()); k = kk(st2, di); m[i] = k; names.setdefault(k, []).append((st2, di.strip()))
    idmaps[prefix] = m
U = pd.DataFrame([{"district_key": k, "state": max(set(v), key=v.count)[0], "district": max(set(v), key=v.count)[1]} for k, v in names.items()]).sort_values(["state", "district"]).reset_index(drop=True)
universe = set(U.district_key); state_of = dict(zip(U.district_key, U.state)); REP["districts"] = len(U); REP["states"] = int(U.state.nunique())
# ------------------------------------------------------------------ 2. monthly activity from the raw update records
def monthly(prefix):
    d = np.load(os.path.join(AR, prefix + ".npz")); df = pd.DataFrame({k: d[k] for k in ["date_serial", "district", "pin", "c1", "c2"]}); n0 = len(df)
    df["dup"] = df.duplicated(keep="first"); df = df[(df.date_serial >= 0) & (df.pin >= 100000) & (df.district >= 0)].copy()
    df["dk"] = df.district.map(idmaps[prefix]); df = df[df.dk.notna()]
    mon = {int(v): (pd.Timestamp("1899-12-30") + pd.Timedelta(days=int(v))).strftime("%Y-%m") for v in np.unique(df.date_serial)}; df["month"] = df.date_serial.map(mon)
    dd = df[~df.dup]; g_all = df.groupby(["dk", "month"]).agg(rows=("c1", "size"), a_all=("c1", "sum"), b_all=("c2", "sum"), days=("date_serial", "nunique")); g_dd = dd.groupby(["dk", "month"]).agg(a_dd=("c1", "sum"), b_dd=("c2", "sum"), rows_dd=("c1", "size"))
    out = g_all.join(g_dd, how="left").reset_index(); out["dup_rows"] = out.rows - out.rows_dd.fillna(0)
    pins = df.groupby(["pin", "dk"]).size().rename("rows").reset_index(); pins["src"] = prefix
    REP[f"{prefix}_rows_in"] = n0; REP[f"{prefix}_rows_used"] = int(len(df)); REP[f"{prefix}_rows_dropped"] = int(n0 - len(df)); REP[f"{prefix}_exact_duplicates"] = int(df.dup.sum())
    del df, dd; return out, pins
bio, pb = monthly("bio"); demo, pd_ = monthly("demo"); print("activity aggregated", flush=True)
bio = bio.rename(columns={"a_all": "bio_5_17_all", "b_all": "bio_17p_all", "a_dd": "bio_5_17", "b_dd": "bio_17p", "rows": "bio_rows", "rows_dd": "bio_rows_dd", "dup_rows": "bio_dup_rows", "days": "bio_days"})
demo = demo.rename(columns={"a_all": "demo_5_17_all", "b_all": "demo_17p_all", "a_dd": "demo_5_17", "b_dd": "demo_17p", "rows": "demo_rows", "rows_dd": "demo_rows_dd", "dup_rows": "demo_dup_rows", "days": "demo_days"})
M = bio.merge(demo, on=["dk", "month"], how="outer").rename(columns={"dk": "district_key"})
M["total_updates"] = M[["bio_5_17", "bio_17p", "demo_5_17", "demo_17p"]].sum(axis=1, min_count=1); M["total_updates_all_rows"] = M[["bio_5_17_all", "bio_17p_all", "demo_5_17_all", "demo_17p_all"]].sum(axis=1, min_count=1)
M["partial_month"] = M.month.isin(PARTIAL_MONTHS); M["state"] = M.district_key.map(state_of); M["state_truncated"] = M.state.isin(TRUNCATED_STATES)
M.to_csv(os.path.join(B, "district_monthly.csv"), index=False); REP["months"] = sorted(M.month.unique())
pp = pd.concat([pb, pd_]).groupby(["pin", "dk"]).rows.sum().reset_index().sort_values(["pin", "rows"], ascending=[True, False])
tot = pp.groupby("pin").rows.sum(); top = pp.drop_duplicates("pin").set_index("pin"); PD = pd.DataFrame({"pin": top.index.astype(str), "district_key": top.dk.values, "share": (top.rows / tot.reindex(top.index)).round(4).values, "n_districts": pp.groupby("pin").dk.nunique().reindex(top.index).values})
PD.to_csv(os.path.join(B, "pin_district.csv"), index=False); pin_dk = dict(zip(PD.pin, PD.district_key)); REP["pins_with_district"] = len(PD); REP["pins_spanning_districts"] = int((PD.n_districts > 1).sum())
# ------------------------------------------------------------------ 3. villages -> district
con = sqlite3.connect(PATHS["mandal_db"])
v = pd.read_sql("""SELECT v.record_id, v.census_state_code||'-'||v.census_district_code||'-'||v.census_subdistrict_code AS mk, v.location_type, v.geo_status, v.census2011_pop, v.census2011_total_agefile, v.census2011_age06_agefile, v.pop2025_est, v.age06_est_2025,
                   v.age06_derived_2025, v.pin_assigned, v.pin_join_ok, c.current_state cs, c.current_district cd FROM village v LEFT JOIN village_current c ON c.record_id = v.record_id""", con)
pairs = v.dropna(subset=["cs", "cd"])[["cs", "cd"]].drop_duplicates(); alias = {}; unmatched = []
by_state = {}
for k in universe: by_state.setdefault(k.split("|")[0], []).append(k)
for cs, cd in zip(pairs.cs, pairs.cd):
    k = kk(cs, cd)
    if k in universe: alias[(cs, cd)] = k; continue
    cands = by_state.get(slug(cs), []); best = max(cands, key=lambda c_: difflib.SequenceMatcher(None, c_.split("|")[1], slug(cd)).ratio(), default=None)
    if best and difflib.SequenceMatcher(None, best.split("|")[1], slug(cd)).ratio() >= 0.86: alias[(cs, cd)] = best
    else: unmatched.append((cs, cd))
v["dk"] = [alias.get((a, b)) for a, b in zip(v.cs, v.cd)]; REP["village_district_pairs_unmatched"] = len(unmatched); REP["village_by_name"] = int(v.dk.notna().sum())
mm = v.dropna(subset=["dk"]).groupby("mk").dk.agg(lambda s: s.value_counts().index[0]); pur = v.dropna(subset=["dk"]).groupby("mk").dk.agg(lambda s: s.value_counts(normalize=True).iloc[0])
mand_dk = mm.to_dict(); fb = v.dk.isna() & v.mk.isin(mand_dk); v.loc[fb, "dk"] = v.loc[fb, "mk"].map(mand_dk); REP["village_by_mandal_mode"] = int(fb.sum())
fp = v.dk.isna() & (v.pin_join_ok == 1) & v.pin_assigned.isin(pin_dk); v.loc[fp, "dk"] = v.loc[fp, "pin_assigned"].map(pin_dk); REP["village_by_pin"] = int(fp.sum()); REP["villages_unmapped"] = int(v.dk.isna().sum()); REP["villages_total"] = len(v)
xw = v.dropna(subset=["dk"]).assign(cd=v.mk.str[:6]).groupby(["dk", "cd"]).size().rename("villages").reset_index(); xw.to_csv(os.path.join(B, "village_district_xwalk.csv"), index=False)   # which 2011 census district each current district's villages come from
mandal_purity = float((pur.reindex(mm.index) * v.dropna(subset=["dk"]).groupby("mk").size().reindex(mm.index)).sum() / v.dropna(subset=["dk"]).groupby("mk").size().sum()); REP["mandal_district_purity"] = round(mandal_purity, 4)
rural = v.location_type == "rural"; v["pop2011"] = np.where(rural, v.census2011_total_agefile, v.census2011_pop)
g = v.dropna(subset=["dk"]).groupby("dk")
P = pd.DataFrame({"villages_total": g.size(), "rural_villages": g.apply(lambda d: int((d.location_type == "rural").sum()), include_groups=False), "census2011_population_mapped": g.pop2011.sum(min_count=1), "census2011_age_0_6_rural": g.census2011_age06_agefile.sum(min_count=1),
                  "estimated_2025_population": g.pop2025_est.sum(min_count=1), "villages_with_2025_estimate": g.pop2025_est.count(), "estimated_2025_age_0_6": g.age06_est_2025.sum(min_count=1), "derived_2025_age_0_6": g.age06_derived_2025.sum(min_count=1),
                  "census_state_code": g.mk.agg(lambda s: s.str[:2].value_counts().index[0])})
P["urban_town_records"] = P.villages_total - P.rural_villages; P.index.name = "district_key"
P = P.reindex(sorted(universe)); P.index.name = "district_key"   # keep districts that have no mapped villages (e.g. fully urban) so centres, schools and network still attach to them
P["urban_town_records"] = P.urban_town_records
# ------------------------------------------------------------------ 4. centres (v8 cleaned list) -> district
cen = []; st_name = {}
for f in glob.glob(os.path.join(PATHS["v8_states_dir"], "*.json")):
    d = json.load(open(f)); st_name[d["code"]] = d["name"]
    for c in d["centres"]: c["state_code"] = d["code"]; c["state_name"] = d["name"]; cen.append(c)
C = pd.DataFrame(cen); C["dk"] = C.pin.astype(str).map(pin_dk); C["link"] = np.where(C.dk.notna(), "PIN", None)
nm = [kk(a, b) if kk(a, b) in universe else None for a, b in zip(C.state_name, C.district)]; mask = C.dk.isna() & pd.Series(nm).notna().values; C.loc[mask, "dk"] = pd.Series(nm)[mask].values; C.loc[mask, "link"] = "NAMES"
REP["centres_total"] = len(C); REP["centres_linked_by_pin"] = int((C.link == "PIN").sum()); REP["centres_linked_by_names"] = int((C.link == "NAMES").sum()); REP["centres_unlinked"] = int(C.dk.isna().sum())
v8map = C.dropna(subset=["dk"]).groupby(["state_code", "district", "dk"]).size().rename("n").reset_index().sort_values("n", ascending=False).drop_duplicates(["state_code", "district"]); v8map.to_csv(os.path.join(B, "v8_district_map.csv"), index=False)
cg = C.dropna(subset=["dk"]).groupby("dk"); P["centres"] = cg.size(); P["centres_enrolment_and_update"] = cg.apply(lambda d: int((~d.type.str.contains("only", case=False, na=False)).sum()), include_groups=False); P["centres_demographic_update_only"] = P.centres - P.centres_enrolment_and_update; P["centre_pins"] = cg.pin.nunique()
Cc = C.dropna(subset=["lat", "lng"]); R = 6371.0; xyz = lambda la, lo: np.c_[R * np.cos(np.radians(la)) * np.cos(np.radians(lo)), R * np.cos(np.radians(la)) * np.sin(np.radians(lo)), R * np.sin(np.radians(la))]; ctree = cKDTree(xyz(Cc.lat.values, Cc.lng.values))
# ------------------------------------------------------------------ 5. schools -> district, MBU camp candidates
mdk = mand_dk; samples = {}; sagg = []; cand_frames = []; meth = {"NAMES": 0, "MANDAL": 0, "PIN": 0, "NONE": 0}
cols = ["UDISE_CODE", "SCHOOL_NAME", "STATE", "DISTRICT", "PINCODE", "LATITUDE", "LONGITUDE", "TOTAL_STUDENTS", "final_mandal_key", "final_assignment_status"]
for ch in pd.read_csv(os.path.join(PK, "03_Schools/Schools_With_Mandal_Assignment.csv"), usecols=cols, dtype=str, keep_default_na=False, na_values=[""], encoding="utf-8-sig", chunksize=200_000):
    ch["st"] = pd.to_numeric(ch.TOTAL_STUDENTS, errors="coerce"); ch["lat"] = pd.to_numeric(ch.LATITUDE, errors="coerce"); ch["lon"] = pd.to_numeric(ch.LONGITUDE, errors="coerce")
    k1 = pd.Series([kk(a, b) for a, b in zip(ch.STATE.fillna(""), ch.DISTRICT.fillna(""))], index=ch.index); dk = k1.where(k1.isin(universe)); meth["NAMES"] += int(dk.notna().sum())
    m2 = ch.final_mandal_key.map(mdk); f2 = dk.isna() & m2.notna(); dk[f2] = m2[f2]; meth["MANDAL"] += int(f2.sum()); p3 = ch.PINCODE.map(pin_dk); f3 = dk.isna() & p3.notna(); dk[f3] = p3[f3]; meth["PIN"] += int(f3.sum()); meth["NONE"] += int(dk.isna().sum()); ch["dk"] = dk
    ok = ch[ch.dk.notna()]; sagg.append(ok.groupby("dk").agg(schools=("UDISE_CODE", "size"), students=("st", lambda s: s.sum(min_count=1)), schools_no_student_count=("st", lambda s: int(s.isna().sum()))).reset_index())
    good = ok[ok.lat.between(6, 38) & ok.lon.between(68, 98) & ok.final_assignment_status.isin(["BOTH_AGREE", "SPATIAL_ONLY", "NAME_ONLY_CONFIDENT"])]
    for dkk, gg in good.groupby("dk"): samples.setdefault(dkk, []).append(gg[["lat", "lon"]].sample(min(60, len(gg)), random_state=1))
    big = good[good.st >= THRESHOLDS["school_camp_min_students"]].copy(); dist, _ = ctree.query(xyz(big.lat.values, big.lon.values)); big["km_to_nearest_centre"] = np.round(dist, 2); cand_frames.append(big[["dk", "UDISE_CODE", "SCHOOL_NAME", "PINCODE", "lat", "lon", "st", "km_to_nearest_centre"]])
    print("schools", len(sagg) * 200000, flush=True)
SA = pd.concat(sagg).groupby("dk").sum(min_count=1); P["schools"] = SA.schools; P["school_students"] = SA.students; REP["school_district_methods"] = meth
cand = pd.concat(cand_frames); cand["students"] = cand.pop("st"); cand = cand[cand.km_to_nearest_centre >= THRESHOLDS["school_far_from_centre_km"]].sort_values(["dk", "students"], ascending=[True, False]).groupby("dk").head(15)
cand.rename(columns={"dk": "district_key", "UDISE_CODE": "udise_code", "SCHOOL_NAME": "school_name", "PINCODE": "pin"}).to_csv(os.path.join(B, "school_camp_candidates.csv"), index=False)
far_all = pd.concat(cand_frames); far_all["far"] = far_all.km_to_nearest_centre >= THRESHOLDS["school_far_from_centre_km"]; fa = far_all.groupby("dk").agg(large_schools=("UDISE_CODE", "size"), large_schools_far_from_centre=("far", "sum"), students_in_far_large_schools=("st", lambda s: float(s[far_all.loc[s.index, "far"]].sum())))
P = P.join(fa)
cen_pts = pd.concat([pd.concat(xs).assign(dk=k) for k, xs in samples.items()]); cp = cen_pts.groupby("dk").agg(centroid_lat=("lat", "median"), centroid_lon=("lon", "median"), centroid_sample=("lat", "size")); P = P.join(cp)
# ------------------------------------------------------------------ 6. Ookla tiles -> district (via mandal)
T = pd.read_csv(os.path.join(PK, "09_Network_Quality_Ookla/Ookla_Tiles_With_Mandal.csv"), dtype={"mandal_key": str}); T = T[T.assignment == "MATCHED_POINT_IN_POLYGON"].copy(); T["dk"] = T.mandal_key.map(mdk)
cd_, cu_, cl_, ct_, cv_ = "avg_d_kbps", "avg_u_kbps", "avg_lat_ms", "tests", "devices"; T["d"] = T[cd_] / 1000; T["u"] = T[cu_] / 1000; T["w"] = T[ct_]; Tn = T[T.dk.notna()]; REP["ookla_tiles_in_districts"] = int(len(Tn)); REP["ookla_tiles_unlinked_to_district"] = int(len(T) - len(Tn))
def ag(g): w = g.w; return pd.Series({"ookla_tiles": len(g), "ookla_tests": int(w.sum()), "download_mbps": round(float((g.d * w).sum() / w.sum()), 2), "upload_mbps": round(float((g.u * w).sum() / w.sum()), 2), "latency_ms": round(float((g[cl_] * w).sum() / w.sum()), 1), "share_tiles_below_10mbps": round(float((g.d < 10).mean()), 3)})
O = Tn.groupby("dk").apply(ag, include_groups=False); P = P.join(O)
# ------------------------------------------------------------------ 7. enrolment (four states) and migration (state level)
E = pd.read_csv(PATHS["enrolment_csv"], dtype=str, encoding="utf-8-sig"); ec = ["age_0_5", "age_5_17", "age_18_greater"]
for c_ in ec: E[c_] = pd.to_numeric(E[c_])
E["dup"] = E.duplicated(["date", "state", "district", "pincode"] + ec, keep="first"); E["month"] = pd.to_datetime(E.date, format="%d-%m-%Y").dt.strftime("%Y-%m"); E["dk"] = [kk(a, b) for a, b in zip(E.state, E.district)]; E["in_u"] = E.dk.isin(universe)
REP["enrolment_rows"] = len(E); REP["enrolment_rows_unmatched_district"] = int((~E.in_u).sum()); EM = E[E.in_u & ~E.dup].groupby(["dk", "month"])[ec].sum().reset_index().rename(columns={"dk": "district_key", "age_0_5": "enrol_0_5", "age_5_17": "enrol_5_17", "age_18_greater": "enrol_18p"}); EM.to_csv(os.path.join(B, "enrolment_monthly.csv"), index=False)
MG = pd.read_csv(os.path.join(PK, "11_Migration_Census2011_D13/State_Migration_Summary.csv"), dtype={"state_code": str}).set_index("state_code"); P["migration_state_total_0_9yrs"] = P.census_state_code.map(MG.migrants_0_9yrs_total_persons); P["migration_state_share_15_29"] = P.census_state_code.map(MG.share_aged_15_29); P["migration_state_top_origins"] = P.census_state_code.map(MG.top_3_last_residence_states)
# ------------------------------------------------------------------ 8. activity coverage by village-bearing PINs and assemble
pa = pd.read_sql("SELECT pin, update_total_excl_dup t, join_ok_villages j FROM pin_activity WHERE t IS NOT NULL", con); pa["dk"] = pa.pin.map(pin_dk); pa = pa.dropna(subset=["dk"]); pa["with_v"] = pa.j > 0
cov = pa.groupby("dk").apply(lambda d: d.t[d.with_v].sum() / d.t.sum() if d.t.sum() else np.nan, include_groups=False); P["activity_share_in_village_pins"] = cov.round(3)
D = U.set_index("district_key").join(P).reset_index(); D["state_truncated"] = D.state.isin(TRUNCATED_STATES)
_cs = {slug(n) for n in st_name.values()}; _m = D.state.map(slug).isin(_cs)   # the centre list is a complete list per state it covers: a district with no linked centre then has 0 listed centres
for _c in ["centres", "centres_enrolment_and_update", "centres_demographic_update_only", "centre_pins"]: D.loc[_m, _c] = D.loc[_m, _c].fillna(0)
D["pins_with_activity"] = D.district_key.map(PD.groupby("district_key").size())
D.to_csv(os.path.join(B, "districts_base.csv"), index=False)
REP["built_utc"] = datetime.datetime.utcnow().isoformat(timespec="seconds") + "Z"; REP["districts_with_population"] = int(D.estimated_2025_population.notna().sum()); REP["districts_with_centres"] = int((D.centres > 0).sum()); REP["districts_with_ookla"] = int(D.ookla_tests.notna().sum()); REP["districts_with_schools"] = int(D.schools.notna().sum())
json.dump(REP, open(os.path.join(B, "build_report.json"), "w"), indent=1, default=str); print(json.dumps(REP, indent=1, default=str)[:3500])
