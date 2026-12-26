"""
Financial inclusion and digital connectivity from Census of India 2011, Houselisting table HH-12 / HL-12
(households availing banking services; households with computer (with / without internet), mobile phone, telephone, TV, vehicles; none of the assets).
Source files: data/raw/census_hl12 (official Excel from censusindia.gov.in, catalog ids 9038-9073). Whole district (rural + urban), plus the rural part.
This is 2011 context: mobile and internet use are far higher today. It is used for comparison between districts, not as a current level.
Outputs: connectivity_census_district.csv (2011 district), connectivity_district.csv (current district, through the SECC crosswalk, same rules as migration).
"""
import os, glob, json
import numpy as np, pandas as pd
HERE = os.path.dirname(os.path.abspath(__file__)); RAW = os.path.join(HERE, "..", "..", "data", "raw", "census_hl12")
COLS = {7: "hh", 8: "bank", 9: "radio", 10: "tv", 11: "comp_net", 12: "comp_nonet", 13: "tel_landline", 14: "tel_mobile", 15: "tel_both", 16: "bicycle", 17: "scooter", 18: "car", 19: "all_five", 20: "none"}


def parse(path):
    df = pd.read_excel(path, header=None, dtype=str)
    d = df[df[5].astype(str).str.startswith("District - ") & df[3].astype(str).eq("00000") & df[6].isin(["Total", "Rural"])].copy()
    out = []
    for _, r in d.iterrows():
        row = {"cd": f"{r[1].zfill(2)}-{r[2].zfill(3)}", "name": r[5].replace("District - ", "").strip(), "area": r[6]}
        for i, k in COLS.items(): row[k] = pd.to_numeric(r[i], errors="coerce")
        out.append(row)
    return out


def shares(g):
    hh = g.hh.where(g.hh > 0)
    return pd.DataFrame({"bank_share": g.bank / hh, "mobile_share": (g.tel_mobile + g.tel_both) / hh, "any_phone_share": (g.tel_landline + g.tel_mobile + g.tel_both) / hh, "computer_share": (g.comp_net + g.comp_nonet) / hh,
                         "internet_computer_share": g.comp_net / hh, "tv_share": g.tv / hh, "no_assets_share": g.none / hh, "vehicle_share": np.nan}, index=g.index)


def main():
    rows = []
    for f in sorted(glob.glob(os.path.join(RAW, "*.xlsx"))): rows += parse(f)
    A = pd.DataFrame(rows)
    # values must add up: banking households cannot exceed households
    bad = A[(A.bank > A.hh) | (A.hh <= 0)]
    A = A[~A.index.isin(bad.index)]
    T = A[A.area == "Total"].set_index("cd"); R = A[A.area == "Rural"].set_index("cd")
    C = shares(T).join(T[["name", "hh"]]); C = C.rename(columns={"hh": "households_2011"})
    Rs = shares(R)[["bank_share", "mobile_share", "computer_share", "no_assets_share"]].add_prefix("rural_")
    C = C.drop(columns=["vehicle_share"]).join(Rs)
    pct = C[["bank_share", "mobile_share", "computer_share", "internet_computer_share", "no_assets_share"]].rank(pct=True) * 100
    C = C.join(pct.add_prefix("pct_"))
    C.round(4).reset_index().to_csv(os.path.join(HERE, "connectivity_census_district.csv"), index=False)
    SD = pd.read_csv(os.path.join(HERE, "secc_district.csv"), usecols=["district_key", "secc_parent_census_district", "secc_reliability"]).rename(columns={"secc_parent_census_district": "cd", "secc_reliability": "reliability"})
    # Mostly urban districts (city districts) have few villages, so the village crosswalk can point at the wrong district (Chennai -> Thiruvallur).
    # For those, use the 2011 district of the same name in the same state when one exists, and say so.
    SD = SD.merge(pd.read_csv(os.path.join(HERE, "secc_district.csv"), usecols=["district_key", "secc_urban_share"]), on="district_key", how="left")
    nm = {(cd[:2], str(n).strip().lower()): cd for cd, n in C["name"].items()}
    ov = 0
    for i, r in SD.iterrows():
        if (r.secc_urban_share or 0) > 0.5 and isinstance(r.cd, str):
            same = nm.get((r.cd[:2], r.district_key.split("|")[1].replace("-", " ")))
            if same and same != r.cd: SD.loc[i, "cd"] = same; SD.loc[i, "reliability"] = "NAME_MATCH"; ov += 1
    # Districts with no village crosswalk at all (city districts such as Mumbai or Kolkata): same-name match inside the state, otherwise nothing.
    B = pd.read_csv(os.path.join(HERE, "districts_base.csv"), usecols=["district_key", "census_state_code"]); add = []
    scode = {k.split("|")[0]: str(int(c)).zfill(2) for k, c in zip(B.district_key, B.census_state_code) if pd.notna(c)}
    for _, r in B[~B.district_key.isin(SD.district_key)].iterrows():
        sc = scode.get(r.district_key.split("|")[0])
        cd = nm.get((sc, r.district_key.split("|")[1].replace("-", " "))) if sc else None
        if cd: add.append({"district_key": r.district_key, "cd": cd, "reliability": "NAME_MATCH"})
    if add: SD = pd.concat([SD.drop(columns=["secc_urban_share"], errors="ignore"), pd.DataFrame(add)], ignore_index=True); ov += len(add)
    M = SD.drop(columns=["secc_urban_share"], errors="ignore").merge(C.reset_index(), on="cd", how="left"); M.loc[M.reliability.eq("MIXED_NOT_USED"), [c for c in M.columns if c not in ("district_key", "cd", "reliability")]] = np.nan
    M.round(4).to_csv(os.path.join(HERE, "connectivity_district.csv"), index=False)
    nat = {k: round(float(C[k].median()), 4) for k in ["bank_share", "mobile_share", "computer_share", "internet_computer_share", "no_assets_share"]}
    rep = {"census_districts": int(len(C)), "dropped_rows": int(len(bad)), "name_match_overrides": ov, "current_districts_with_values": int(M.bank_share.notna().sum()), "current_districts": int(len(M)), "median_of_districts": nat,
           "source": "Census of India 2011, Houselisting HH-12 (official Excel, censusindia.gov.in catalog 9038-9073)"}
    json.dump(rep, open(os.path.join(HERE, "connectivity_report.json"), "w"), indent=1); print(json.dumps(rep, indent=1))


if __name__ == "__main__":
    main()
