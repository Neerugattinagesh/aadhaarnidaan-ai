"""
Builds district-level migration indicators from the Census of India 2011 D-series tables downloaded by scripts/fetch-census-migration.py:
  D-01  population by place of birth        (state files with a row block per district)
  D-02  migrants by place of last residence and duration of residence
Output (pipeline/build/): migration_census_district.csv (one row per 2011 census district) and migration_district.csv (one row per current district).
Rules: Census 2011 districts are mapped to today's districts with the same village crosswalk as SECC (DIRECT / PARENT_AREA; MIXED_NOT_USED gets no numbers).
Values that are missing in the Excel are left empty, never zero. The figures describe 2011 and are NOT current migration.
Usage: python build_migration.py [dir_with_xlsx_and_manifest.csv]
"""
import os, sys, csv, re, json
import numpy as np, pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("AN_MIGRATION_DIR", os.path.join(HERE, "..", "..", "data", "raw", "census_migration"))
num = lambda s: pd.to_numeric(s, errors="coerce")


def files(kind):
    out = []
    for r in csv.DictReader(open(os.path.join(SRC, "manifest.csv"))):
        t = r["title"]
        if re.search(rf"\b{kind}:", t) and "Appendix" not in t and "(SC)" not in t and "(ST)" not in t and "Cities" not in t and "India - " + kind + ":" in t and not t.rstrip().endswith("India - 2011"):
            out.append(os.path.join(SRC, r["file"]))
    return out


def read(path, skip):
    return pd.read_excel(path, header=None, dtype=str, skiprows=skip)


def d01():
    recs, states = {}, None
    for f in files("D-01"):
        x = read(f, 5); x = x[x[1].notna() & x[2].notna() & (x[2] != "000") & (x[2] != "District")]
        for (st, di), g in x.groupby([1, 2], sort=False):
            lab = g[4].tolist(); tot = num(g[5]).tolist(); per = dict(zip(lab, tot)) if len(set(lab)) == len(lab) else {l: t for l, t in zip(lab[::-1], tot[::-1])}
            # state-of-birth rows sit between "States in India beyond ..." and "Born Outside India"
            i0, i1 = lab.index("States in India beyond the state of enumeration") + 1, lab.index("Born Outside India")
            origins = {lab[i]: tot[i] for i in range(i0, i1)}
            states = states or set(origins)
            recs[f"{st}-{di}"] = {"census_district": f"{st}-{di}", "area_name_2011": g[3].iloc[0], "pop_2011": per.get("Total Population"), "born_in_place": per.get("Born in the place of enumeration"),
                                  "born_elsewhere_district": per.get("Born elsewhere in the district of enumeration"), "born_other_districts_state": per.get("Born in other districts of the state"),
                                  "born_other_states": per.get("States in India beyond the state of enumeration"), "born_outside_india": per.get("Born Outside India"), "_o1": origins}
    return recs, states or set()


def d02(states):
    recs = {}
    for f in files("D-02"):
        x = read(f, 4); x = x[x[1].notna() & x[2].notna() & (x[2] != "000") & (x[2] != "District") & (x[5] == "Total") & (x[6] == "Total")]
        for (st, di), g in x.groupby([1, 2], sort=False):
            lab = g[4].tolist(); tot = num(g[7]); rec = num(g[10]) + num(g[13]) + num(g[16])   # less than 1 + 1-4 + 5-9 years
            T, R = dict(zip(lab, tot)), dict(zip(lab, rec))
            if "Total" not in T: continue
            i0 = lab.index("States in India beyond the state of enumeration") + 1 if "States in India beyond the state of enumeration" in T else None
            orig = {}
            if i0 is not None:
                for i in range(i0, len(lab)):
                    if lab[i] not in states: break
                    orig[lab[i]] = R.get(lab[i]) if pd.notna(R.get(lab[i])) else np.nan
            recs[f"{st}-{di}"] = {"migrants_total": T.get("Total"), "migrants_within_state": T.get("Within the state of enumeration but outside the place of enumeration"), "migrants_other_states": T.get("States in India beyond the state of enumeration"),
                                  "recent_0_9_total": R.get("Total"), "recent_0_9_other_states": R.get("States in India beyond the state of enumeration"), "recent_lt1_total": float(num(g[10]).iloc[0]) if len(g) else np.nan, "_o2": orig}
    return recs


def top(d, k=3):
    v = sorted(((n, c) for n, c in d.items() if pd.notna(c) and c > 0), key=lambda t: -t[1])[:k]
    return json.dumps([{"state": n, "persons": int(c)} for n, c in v]) if v else ""


def main():
    a, states = d01(); b = d02(states); rows = []
    for cd, r in a.items():
        o1 = r.pop("_o1"); o2 = b.get(cd, {}).copy(); o2d = o2.pop("_o2", {}); r.update(o2)
        r["top_birth_states"] = top(o1); r["top_recent_origin_states"] = top(o2d)
        p = r["pop_2011"]
        if pd.notna(p) and p > 0:
            r["not_born_here_share"] = round(1 - r["born_in_place"] / p, 4) if pd.notna(r["born_in_place"]) else np.nan
            r["other_state_born_share"] = round(r["born_other_states"] / p, 4) if pd.notna(r["born_other_states"]) else np.nan
            r["recent_migrants_per_1000"] = round(r["recent_0_9_total"] / p * 1000, 1) if pd.notna(r.get("recent_0_9_total")) else np.nan
        rt = r.get("recent_0_9_total")
        r["recent_other_state_share_of_recent"] = round(r["recent_0_9_other_states"] / rt, 4) if pd.notna(rt) and rt > 0 and pd.notna(r.get("recent_0_9_other_states")) else np.nan
        rows.append(r)
    C = pd.DataFrame(rows); C.to_csv(os.path.join(HERE, "migration_census_district.csv"), index=False)
    S = pd.read_csv(os.path.join(HERE, "secc_district.csv"), usecols=["district_key", "secc_parent_census_district", "secc_parent_villages_share", "secc_parent_split_share", "secc_reliability"]).rename(
        columns={"secc_parent_census_district": "census_district", "secc_reliability": "migration_reliability", "secc_parent_villages_share": "parent_villages_share", "secc_parent_split_share": "parent_split_share"})
    M = S.merge(C, on="census_district", how="left")
    keep = [c for c in C.columns if c not in ("census_district", "area_name_2011")]
    M.loc[M.migration_reliability.eq("MIXED_NOT_USED"), keep] = np.nan
    M.to_csv(os.path.join(HERE, "migration_district.csv"), index=False)
    rep = {"census_districts_parsed": int(len(C)), "with_d02": int(C.migrants_total.notna().sum()), "current_districts": int(len(M)), "by_reliability": M.migration_reliability.value_counts().to_dict(),
           "districts_with_numbers": int(M.pop_2011.notna().sum()), "reference_period": "Census 2011 (D-01, D-02); not current migration", "source": "Census of India 2011, D-series, censusindia.gov.in"}
    json.dump(rep, open(os.path.join(HERE, "migration_report.json"), "w"), indent=1); print(json.dumps(rep, indent=1))


if __name__ == "__main__":
    main()
