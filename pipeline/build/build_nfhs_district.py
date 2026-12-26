"""
District-wise NFHS-5 (2019-21) with NFHS-4 (2015-16) for scheme-related coverage measures.
Source: IIPS district fact sheets, digitised by SaiSiddhardhaKalla/NFHS (India.csv, 707 districts, matched to Census 2011 codes). Secondary source: checked here by matching names to our 781 districts.
Matching: EXACT slug match within the state, or an ALIAS from the reviewed table below (rename / spelling only, same area). Districts whose boundaries changed (split, merged, re-drawn) are NOT aliased and get no numbers.
NFHS-4 values of exactly 0 are missing values in this file (133 districts new in NFHS-5) and are dropped, never used as zero. NFHS-5 zero for vaccination is treated as missing.
"""
import os, re, json
import pandas as pd
HERE = os.path.dirname(os.path.abspath(__file__))
MEAS = {"health_insurance": "Households with any usual member covered under a health insurance/financing scheme (%)", "clean_cooking_fuel": "Households using clean fuel for cooking (%)", "electricity": "Population living in households with electricity (%)",
        "improved_sanitation": "Population living in households that use an improved sanitation facility (%)", "improved_drinking_water": "Population living in households with an improved drinkingwater source (%)",
        "birth_registration_u5": "Children under age 5 years whose birth was registered with the civil authority (%)", "institutional_births": "Institutional births (%)",
        "women_literate": "Women who are literate (%)", "women_10yr_schooling": "Women with 10 or more years of schooling (%)", "female_ever_school_6plus": "Female population age 6 years and above who ever attended school (%)",
        "full_vaccination_12_23m": "Children age 12-23 months fully vaccinated based on information from either vaccination card or mother's recall (%)"}
STATE_ALIAS = {"andaman-and-nicobar-island": "andaman-and-nicobar-islands", "nct-of-delhi": "delhi", "dadra-and-nagar-haveli": "dadra-and-nagar-haveli-and-daman-and-diu", "daman-and-diu": "dadra-and-nagar-haveli-and-daman-and-diu"}
# (state, NFHS slug) -> our slug.  Renames and spellings only; area unchanged.
A = {"andaman-and-nicobar-islands": {"nicobar": "nicobars", "south-andaman": "south-andamans"}, "assam": {"kamrup-metropolitan": "kamrup-metro", "karimganj": "sribhumi", "morigaon": "marigaon"},
     "bihar": {"purba-champaran": "purbi-champaran"}, "chhattisgarh": {"baloda-bazar": "balodabazar-bhatapara", "balrampur": "balrampur-ramanujganj", "dantewada": "dakshin-bastar-dantewada", "kodagaon": "kondagaon", "koriya": "korea"},
     "gujarat": {"aravali": "arvalli", "banaskantha": "banas-kantha", "chhota-udaipur": "chhotaudepur", "panchmahal": "panch-mahals", "sabarkantha": "sabar-kantha", "the-dangs": "dangs"},
     "haryana": {"dadri": "charkhi-dadri", "gurgaon": "gurugram", "mewat": "nuh"}, "himachal-pradesh": {"lahul-and-spiti": "lahaul-and-spiti"},
     "jammu-and-kashmir": {"badgam": "budgam", "bandipore": "bandipora", "baramula": "baramulla", "punch": "poonch", "shupiyan": "shopian"},
     "jharkhand": {"kodarma": "koderma", "pashchimi-singhbhum": "west-singhbhum", "purbi-singhbhum": "east-singhbum", "sahibganj": "sahebganj"},
     "karnataka": {"bagalkot": "bagalkote", "bangalore-rural": "bengaluru-rural", "belgaum": "belagavi", "bellary": "ballari", "bijapur": "vijayapura", "chikmagalur": "chikkamagaluru", "gulbarga": "kalaburagi", "mysore": "mysuru", "shimoga": "shivamogga", "tumkur": "tumakuru"},
     "lakshadweep": {"lakshadweep": "lakshadweep-district"}, "madhya-pradesh": {"hoshangabad": "narmadapuram"},
     "maharashtra": {"ahmednagar": "ahilyanagar", "aurangabad": "chhatrapati-sambhajinagar", "bid": "beed", "buldana": "buldhana", "gondiya": "gondia", "osmanabad": "dharashiv", "raigarh": "raigad"},
     "meghalaya": {"ribhoi": "ri-bhoi"}, "mizoram": {"saiha": "siaha"},
     "delhi": {"central": "central-delhi", "east": "east-delhi", "north": "north-delhi", "north-east": "north-east-delhi", "north-west": "north-west-delhi", "south": "south-delhi", "south-east": "south-east-delhi", "south-west": "south-west-delhi", "west": "west-delhi"},
     "odisha": {"anugul": "angul", "baleshwar": "balasore", "baudh": "boudh", "debagarh": "deogarh", "jajapur": "jajpur", "nabarangapur": "nabarangpur", "subarnapur": "sonepur"},
     "punjab": {"firozpur": "ferozepur", "gurudaspur": "gurdaspur", "muktsar": "sri-muktsar-sahib", "sahibzada-ajit-singh-nagar": "s-a-s-nagar"}, "rajasthan": {"chittaurgarh": "chittorgarh", "dhaulpur": "dholpur", "jalor": "jalore"},
     "tamil-nadu": {"the-nilgiris": "nilgiris"}, "telangana": {"komaram-bheem-asifabad": "kumuram-bheem-asifabad", "medchalmalkajgiri": "medchal-malkajgiri"},
     "uttar-pradesh": {"faizabad": "ayodhya", "jyotiba-phule-nagar": "amroha", "kanshiram-nagar": "kasganj", "mahamaya-nagar": "hathras", "sant-ravidas-nagar-bhadohi": "bhadohi"},
     "west-bengal": {"haora": "howrah", "hugli": "hooghly", "koch-bihar": "cooch-behar", "maldah": "malda", "north-twenty-four-parganas": "north-24-parganas", "paschim-barddhaman": "paschim-bardhaman", "purba-barddhaman": "purba-bardhaman", "puruliya": "purulia", "south-twenty-four-parganas": "south-24-parganas"}}


def slug(s): return re.sub(r"[^a-z0-9]+", "-", str(s).lower().replace("&", "and")).strip("-")


def main():
    n = pd.read_csv(os.path.join(HERE, "nfhs5_district_source.csv"), low_memory=False); n["State"] = n.State.str.strip(); n = n[~n.District.str.contains("Data Not Available", case=False)]
    base = pd.read_csv(os.path.join(HERE, "districts_base.csv"), usecols=["district_key", "state", "district"]).set_index("district_key"); keys = set(base.index)
    inv = {v: k for k, v in MEAS.items()}; n = n[n.Indicator.isin(inv)].copy(); n["m"] = n.Indicator.map(inv)
    for c in ("NFHS 5", "NFHS 4"): n[c] = pd.to_numeric(n[c], errors="coerce")
    n.loc[n["NFHS 4"] == 0, "NFHS 4"] = float("nan"); n.loc[(n.m == "full_vaccination_12_23m") & (n["NFHS 5"] == 0), "NFHS 5"] = float("nan")
    rows, unmatched, seen = [], [], {}
    for (st, dt), g in n.groupby(["State", "District"]):
        s = STATE_ALIAS.get(slug(st), slug(st)); d = slug(dt)
        if f"{s}|{d}" in keys: dk, how = f"{s}|{d}", "EXACT"
        elif d in A.get(s, {}) and f"{s}|{A[s][d]}" in keys: dk, how = f"{s}|{A[s][d]}", "ALIAS"
        else: unmatched.append(f"{st} / {dt}"); continue
        if dk in seen: unmatched.append(f"{st} / {dt} (duplicate of {seen[dk]})"); continue
        seen[dk] = f"{st} / {dt}"; r = {"district_key": dk, "nfhs_state": st, "nfhs_district": dt, "match_method": how}
        for m, gm in g.groupby("m"): r[m + "_5"] = gm["NFHS 5"].iloc[0]; r[m + "_4"] = gm["NFHS 4"].iloc[0]
        rows.append(r)
    out = pd.DataFrame(rows).sort_values("district_key"); out.to_csv(os.path.join(HERE, "nfhs_district.csv"), index=False)
    # states where our district list differs from NFHS-5's: boundaries have changed since 2019-21
    ours = base.groupby("state").size(); nf = out.assign(state=out.district_key.map(base.state)).groupby("state").size()
    rep = {"nfhs_districts_in_source": int(n.groupby(["State", "District"]).ngroups), "matched": len(out), "exact": int((out.match_method == "EXACT").sum()), "alias": int((out.match_method == "ALIAS").sum()), "unmatched_nfhs": unmatched,
           "our_districts_without_nfhs": int(len(keys) - len(out)), "states_with_district_changes": {s: {"ours": int(ours[s]), "matched": int(nf.get(s, 0))} for s in ours.index if ours[s] != nf.get(s, 0)}}
    json.dump(rep, open(os.path.join(HERE, "nfhs_district_report.json"), "w"), indent=1); print(json.dumps({k: v for k, v in rep.items() if k != "states_with_district_changes"}, indent=1))


if __name__ == "__main__":
    main()
