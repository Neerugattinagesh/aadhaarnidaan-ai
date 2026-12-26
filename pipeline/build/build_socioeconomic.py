"""
Socio-economic backwardness from SECC 2011-12 (Development Data Lab SHRUG v2.2, rural households), for districts and sub-districts.
Index (0-100, higher = more deprived) = mean percentile rank across India of six indicators:
  illiteracy (1 - share with any education), landlessness (1 - share of households owning land), manual labour as main income, kutcha walls (1 - solid walls),
  no salaried household member, low income (1 - share of households with the highest earner at Rs 5,000+/month).
Needs at least 4 of the 6. It is OUR composite for prioritisation, not an official classification, and it describes rural households in 2011-12.
Mostly urban districts (urban share > 50%) are not assessed because the indicators are rural-only.
Official flag: NITI Aayog Aspirational Districts (aspirational_districts.csv, 112 districts), kept separate from the index.
Outputs: socioeconomic_census_district.csv, socioeconomic_subdistrict.csv, socioeconomic_district.csv (current districts), socioeconomic_report.json
"""
import os, sys, json, sqlite3
import numpy as np, pandas as pd
HERE = os.path.dirname(os.path.abspath(__file__)); X = os.environ.get("AN_EXTRA", "/home/claude"); DB = os.environ.get("AN_DB", "/home/claude/work/db/aadhaarnidaan.sqlite")
IND = {"illiteracy": ("ed_some_share", True), "landless": ("land_own_share", True), "manual_labour_income": ("inc_source_manlab_share", False), "kutcha_walls": ("wall_mat_solid_share", True),
       "no_salaried_member": ("salary_any_share", True), "low_income": ("inc_5k_plus_share", True)}
LABEL = {"illiteracy": "No education", "landless": "Landless households", "manual_labour_income": "Manual labour as main income", "kutcha_walls": "Kutcha (non-solid) walls", "no_salaried_member": "No salaried member", "low_income": "Top earner under Rs 5,000/month"}


def indicators(df):
    out = pd.DataFrame(index=df.index)
    for k, (col, inv) in IND.items(): out[k] = (1 - df[col]) if inv else df[col]
    return out


def index_of(ind):
    pr = ind.rank(pct=True) * 100; n = ind.notna().sum(axis=1); sc = pr.mean(axis=1); sc[n < 4] = np.nan
    return sc.round(1), pr


def band(s):
    return None if pd.isna(s) else "MOST_BACKWARD_FIFTH" if s >= 80 else "BACKWARD" if s >= 60 else "MIDDLE" if s >= 40 else "BETTER_OFF"


def main():
    R = pd.read_csv(os.path.join(X, "x1", "secc_rural_pc11dist.csv"), dtype={"pc11_state_id": str, "pc11_district_id": str}); R["cd"] = R.pc11_state_id.str.zfill(2) + "-" + R.pc11_district_id.str.zfill(3)
    R = R[R.secc_hh >= 1000].set_index("cd"); ind = indicators(R); sc, pr = index_of(ind)
    C = pd.concat([R[["secc_hh"]].rename(columns={"secc_hh": "rural_households"}), ind.round(4), sc.rename("index"), pr.add_prefix("pct_").round(1)], axis=1); C["band"] = C["index"].map(band)
    C["sc_st_share"] = ((R.sc_share.fillna(0) + R.st_share.fillna(0)).where(R.sc_share.notna() | R.st_share.notna())).round(4); C.reset_index().to_csv(os.path.join(HERE, "socioeconomic_census_district.csv"), index=False)
    # sub-districts with names from the village database
    S = pd.read_csv(os.path.join(X, "x1", "secc_rural_pc11subdist.csv"), dtype={"pc11_state_id": str, "pc11_district_id": str, "pc11_subdistrict_id": str})
    S["cd"] = S.pc11_state_id.str.zfill(2) + "-" + S.pc11_district_id.str.zfill(3); S["sd"] = S.pc11_subdistrict_id.str.zfill(5); S = S[S.secc_hh >= 300].reset_index(drop=True)
    si = indicators(S); S["index"], _ = index_of(si); S["band"] = S["index"].map(band)
    con = sqlite3.connect(DB); nm = pd.read_sql("select census_state_code||'-'||census_district_code cd, census_subdistrict_code sd, subdistrict, count(*) n from village where census_subdistrict_code is not null group by 1,2,3", con)
    nm = nm.sort_values("n", ascending=False).drop_duplicates(["cd", "sd"])[["cd", "sd", "subdistrict"]]
    S = S.merge(nm, on=["cd", "sd"], how="left"); keep = ["cd", "sd", "subdistrict", "secc_hh", "index", "band"]; S = pd.concat([S[keep], si.round(4)], axis=1)
    S.to_csv(os.path.join(HERE, "socioeconomic_subdistrict.csv"), index=False)
    # current districts via the SECC crosswalk (same rules as migration)
    SD = pd.read_csv(os.path.join(HERE, "secc_district.csv"), usecols=["district_key", "secc_parent_census_district", "secc_reliability", "secc_urban_share"]).rename(columns={"secc_parent_census_district": "cd", "secc_reliability": "reliability"})
    M = SD.merge(C.reset_index(), on="cd", how="left")
    M["status"] = np.where(M.reliability.eq("MIXED_NOT_USED"), "MIXED_NOT_USED", np.where(M.secc_urban_share.fillna(0) > 0.5, "MOSTLY_URBAN_NOT_ASSESSED", np.where(M["index"].isna(), "NO_DATA", "ASSESSED")))
    num_cols = [c for c in M.columns if c not in ("district_key", "cd", "reliability", "secc_urban_share", "status")]
    M.loc[M.status != "ASSESSED", num_cols] = np.nan
    A = pd.read_csv(os.path.join(HERE, "aspirational_districts.csv")); M = M.merge(A[["district_key", "serial", "match_note"]].rename(columns={"serial": "aspirational_serial", "match_note": "aspirational_note"}), on="district_key", how="left")
    M.to_csv(os.path.join(HERE, "socioeconomic_district.csv"), index=False)
    asp = M[M.aspirational_serial.notna()]
    rep = {"census_districts_scored": int(C["index"].notna().sum()), "subdistricts_scored": int(S["index"].notna().sum()), "current_districts": len(M), "status": M.status.value_counts().to_dict(), "bands": M.band.value_counts().to_dict(),
           "aspirational_total": int(len(A)), "aspirational_assessed": int((asp.status == "ASSESSED").sum()), "aspirational_in_top_two_bands": int(asp.band.isin(["MOST_BACKWARD_FIFTH", "BACKWARD"]).sum()),
           "source": "SECC 2011-12 via Development Data Lab SHRUG v2.2 (CC BY-NC-SA 4.0); Aspirational Districts list from NITI Aayog as reproduced on Wikipedia (2018 list, 112 districts)"}
    json.dump(rep, open(os.path.join(HERE, "socioeconomic_report.json"), "w"), indent=1); print(json.dumps(rep, indent=1))


if __name__ == "__main__":
    main()
