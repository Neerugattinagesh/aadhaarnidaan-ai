"""
Enrolment review (read-only on every input), run AFTER build_district_base.py and build_district_extras.py.
Compares each district's new enrolments (last 12 complete months, UIDAI enrolment master) with its estimated population, against all other districts.
THIS IS A REVIEW-QUEUE SIGNAL, NOT A FRAUD FINDING. High enrolment has ordinary causes (births, backlog clearing, camps, school drives, in-migration,
a population estimate that is too low). Whether any Aadhaar is fake can only be tested with UIDAI's own checks (biometric de-duplication, operator
rejection and re-enrolment records, demographic mismatches), which are not in the supplied data.
"""
import os, re, sys, json
import numpy as np, pandas as pd
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
from config import PATHS, PARTIAL_MONTHS, THRESHOLDS
B = PATHS["build"]; PK = PATHS["package"]; X = os.environ.get("AN_EXTRA", "/home/claude")
def slug(s): return re.sub(r"[^a-z0-9]+", "-", re.sub(r"\b(the)\b", " ", str(s).lower().replace("&", " and "))).strip("-")
kk = lambda a, b: f"{slug(a)}|{slug(b)}"; STATE_FIX = {"andra": "Andhra Pradesh"}
TH = {"z_flag": 3.0, "min_window_enrolments": 500, "min_rate_vs_median": 2.0, "pin_top3_share": 0.40, "pin_min_active": 15, "spike_ratio": 3.0, "spike_min_month": 1000, "dup_share_floor": 0.10, "min_population_coverage": 0.70, "max_parent_urban_share": 0.35}
D = pd.read_csv(os.path.join(B, "districts_base.csv")).set_index("district_key", drop=False); universe = set(D.index)
M = pd.read_csv(os.path.join(B, "district_monthly.csv")); months = sorted(M.month.unique()); complete = [m for m in months if m not in PARTIAL_MONTHS]; win = complete[-12:]
pin_dk = dict(pd.read_csv(os.path.join(B, "pin_district.csv"), dtype=str)[["pin", "district_key"]].values)
E = pd.read_csv(os.environ.get("AN_ENROLMENT_MASTER", os.path.join(X, "x3", "ENROLLMENT_DATA_MASTER.csv")), dtype={"pincode": str, "state": "category", "district": "category"}, usecols=["date", "state", "district", "pincode", "age_0_5", "age_5_17", "age_18_greater"])
ec = ["age_0_5", "age_5_17", "age_18_greater"]; E["dup"] = E.duplicated(keep="first")
pairs = E[["state", "district"]].drop_duplicates(); pairs["k"] = [kk(STATE_FIX.get(str(a).strip().lower(), a), b) for a, b in zip(pairs.state, pairs.district)]
E = E.merge(pairs, on=["state", "district"], how="left"); E["dk"] = E.k.where(E.k.isin(universe)); E["dk"] = E.dk.fillna(E.pincode.map(pin_dk))
E["month"] = pd.to_datetime(E.date, format="%d-%m-%Y").dt.strftime("%Y-%m"); E["n"] = E[ec].sum(axis=1)
dupshare = E.groupby("dk").dup.mean().rename("exact_duplicate_row_share")
C = E[~E.dup & E.dk.notna()]
W = C[C.month.isin(win)]
R = W.groupby("dk")[ec].sum().rename(columns={"age_0_5": "enrol_0_5", "age_5_17": "enrol_5_17", "age_18_greater": "enrol_18p"}); R["enrol_total"] = R.sum(axis=1)
pin_tot = W.groupby(["dk", "pincode"]).n.sum().reset_index().sort_values(["dk", "n"], ascending=[True, False]); g = pin_tot.groupby("dk")
R["active_pins"] = g.size(); R["top3_pin_share"] = g.n.apply(lambda s: s.head(3).sum() / s.sum() if s.sum() else np.nan)
mon = C.groupby(["dk", "month"]).n.sum().unstack().reindex(columns=complete); R["peak_month_ratio"] = (mon.max(axis=1) / mon.median(axis=1)).reindex(R.index); R["peak_month"] = mon.idxmax(axis=1).reindex(R.index); R["peak_month_value"] = mon.max(axis=1).reindex(R.index)
allm = C.groupby("dk")[ec].sum(); R["enrol_all_months_total"] = allm.sum(axis=1).reindex(R.index); R["enrol_all_months_0_5"] = allm.age_0_5.reindex(R.index); R["enrol_all_months_5_17"] = allm.age_5_17.reindex(R.index); R["enrol_all_months_18p"] = allm.age_18_greater.reindex(R.index)
R["enrol_all_first_month"] = C.month.min(); R["enrol_all_last_month"] = C.month.max()
R = R.join(dupshare, how="left").reindex(D.index)
# ---- denominators: estimated 2025 population (rural villages + census towns). Urban-dominated districts are not assessed.
elig = (D.activity_share_in_village_pins >= THRESHOLDS["urban_dominated_share"]) & D.estimated_2025_population.notna() & (D.estimated_2025_population > 0)
SE = pd.read_csv(os.path.join(B, "secc_district.csv")).set_index("district_key").reindex(D.index)
cov = D.estimated_2025_population / SE.secc_population.where(SE.secc_reliability == "DIRECT"); R["population_coverage_vs_secc"] = cov   # estimated 2025 population (rural + census towns) against SECC 2011-12 population (rural + urban)
verified = ((SE.secc_reliability == "DIRECT") & (cov >= TH["min_population_coverage"])) | ((SE.secc_reliability == "PARENT_AREA") & (SE.secc_urban_share < TH["max_parent_urban_share"]))
R["denominator_check"] = np.where(verified, "VERIFIED_AGAINST_SECC", np.where(SE.secc_reliability.isna() | (SE.secc_reliability == "MIXED_NOT_USED"), "CANNOT_CHECK_NO_SECC_LINK", "FAILED_OR_URBAN_DOMINATED"))
elig = elig & verified   # statutory-town population is missing from the estimate, so a city district would show a falsely high rate; only districts whose denominator could be checked are assessed
R["eligible"] = elig; pop = D.estimated_2025_population.where(elig); age6_src = D.estimated_2025_age_0_6.where(D.estimated_2025_age_0_6 > 0).fillna(D.derived_2025_age_0_6.where(D.derived_2025_age_0_6 > 0)); age6 = age6_src.where(elig)   # where the source estimate is missing (stored as 0, e.g. West Bengal) the derived allocation is used
R["total_per_1000_pop"] = R.enrol_total / pop * 1000; R["adult_18p_per_1000_pop"] = R.enrol_18p / pop * 1000; R["child_0_5_per_1000_age0_6"] = R.enrol_0_5 / age6 * 1000; R["child_5_17_per_1000_pop"] = R.enrol_5_17 / pop * 1000
def robust_z(s):
    v = np.log1p(s.where(s > 0)); med = v.median(); mad = (v - med).abs().median() * 1.4826
    return (v - med) / (mad if mad > 0 else np.nan)
for c in ["total_per_1000_pop", "adult_18p_per_1000_pop", "child_0_5_per_1000_age0_6"]:
    R[c.replace("per_1000", "z").replace("_pop", "").replace("_age0_6", "")] = robust_z(R[c]); R[c + "_vs_median"] = R[c] / R[c].median()
R["pct_total"] = R.total_per_1000_pop.rank(pct=True) * 100
# ---- flags
fl = []
for dk, r in R.iterrows():
    f = []; big = r.enrol_total >= TH["min_window_enrolments"] if pd.notna(r.enrol_total) else False
    if r.eligible and big:
        if r.get("adult_18p_z", np.nan) >= TH["z_flag"] and r.adult_18p_per_1000_pop_vs_median >= TH["min_rate_vs_median"]: f.append("ADULT_ENROLMENT_HIGH")
        if r.get("child_0_5_z", np.nan) >= TH["z_flag"] and r.child_0_5_per_1000_age0_6_vs_median >= TH["min_rate_vs_median"]: f.append("CHILD_0_5_ENROLMENT_HIGH")
        if r.get("total_z", np.nan) >= TH["z_flag"] and r.total_per_1000_pop_vs_median >= TH["min_rate_vs_median"]: f.append("TOTAL_ENROLMENT_HIGH")
    if big and r.active_pins >= TH["pin_min_active"] and r.top3_pin_share >= TH["pin_top3_share"]: f.append("ENROLMENT_CONCENTRATED_IN_FEW_PINS")
    if pd.notna(r.peak_month_ratio) and r.peak_month_ratio >= TH["spike_ratio"] and r.peak_month_value >= TH["spike_min_month"]: f.append("ONE_MONTH_SPIKE")
    if pd.notna(r.exact_duplicate_row_share) and r.exact_duplicate_row_share >= TH["dup_share_floor"]: f.append("HIGH_EXACT_DUPLICATE_SHARE")
    fl.append(f)
R["flags"] = [";".join(f) for f in fl]
rate_flags = {"ADULT_ENROLMENT_HIGH", "CHILD_0_5_ENROLMENT_HIGH", "TOTAL_ENROLMENT_HIGH"}
R["review_level"] = ["NOT_ASSESSED_NO_POPULATION_DENOMINATOR" if (not e and pd.notna(t)) else ("NO_ENROLMENT_RECORDS" if pd.isna(t) else ("REVIEW" if set(f) & rate_flags else ("WATCH" if f else "NO_SIGNAL"))) for e, t, f in zip(R.eligible, R.enrol_total, fl)]
# ---- state-level holders (UIDAI, 28 Feb 2026): context only
H = pd.read_csv(os.path.join(PK, "06_Aadhaar_Holders/State_Aadhaar_Holders_UIDAI_28Feb2026.csv")); H["s"] = H.state_ut_uidai.map(slug)
alias = {"a-and-n-islands": "andaman-and-nicobar-islands", "dnh-dd": "dadra-and-nagar-haveli-and-daman-and-diu", "jammu-kashmir": "jammu-and-kashmir", "nct-of-delhi": "delhi", "odisha": "odisha", "uttarakhand": "uttarakhand"}
H["s"] = H.s.replace(alias); hs = H.set_index("s")
D["state_slug"] = D.state.map(slug); R["state"] = D.state; R["state_slug"] = D.state_slug
miss = sorted(set(D.state_slug) - set(hs.index)); print("states without a UIDAI holders row:", miss)
for src, dst in {"projected_population_2025": "state_projected_population_2025", "estimated_aadhaar_holders_live": "state_estimated_holders_live", "penetration_pct_live_recomputed": "state_penetration_pct"}.items(): R[dst] = R.state_slug.map(hs[src])
R["state_window_enrolments"] = R.groupby("state").enrol_total.transform("sum"); R["state_enrol_per_1000_projected_pop"] = R.state_window_enrolments / R.state_projected_population_2025 * 1000
def sat(p, f):
    if pd.isna(p): return "UNKNOWN"
    if "ADULT_ENROLMENT_HIGH" not in f: return "NOT_RELEVANT"
    return "LOW_SATURATION_BACKLOG_PLAUSIBLE" if p < 90 else ("HIGH_SATURATION_NEW_ADULTS_UNEXPECTED" if p >= 98 else "MID_SATURATION")
R["adult_flag_saturation_context"] = [sat(p, f) for p, f in zip(R.state_penetration_pct, fl)]
R.index.name = "district_key"; R.drop(columns=["state_slug"]).to_csv(os.path.join(B, "enrolment_review.csv"))
rep = {"window_months": win, "thresholds": TH, "levels": R.review_level.value_counts().to_dict(), "flag_counts": pd.Series([x for f in fl for x in f]).value_counts().to_dict(), "states_without_holders_row": miss, "districts_assessed": int((R.review_level.isin(["REVIEW", "WATCH", "NO_SIGNAL"])).sum()),
       "state_context_source": "UIDAI State/UT-wise Aadhaar saturation report, 28-Feb-2026 (published estimate, state level only)", "built": pd.Timestamp.now("UTC").isoformat(timespec="seconds")}
json.dump(rep, open(os.path.join(B, "enrolment_review_report.json"), "w"), indent=1, default=str); print(json.dumps(rep, indent=1, default=str))
