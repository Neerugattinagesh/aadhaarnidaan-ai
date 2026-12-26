"""Agent 8 - Child MBU Agent. LIMITS: MBU-specific counts and single-year child ages are not in the data. This agent therefore reports a PROXY
(biometric updates at ages 5-17 per 1,000 mapped population, relative across districts) and the school-based camp list. It does not count children owed an MBU."""
import numpy as np, pandas as pd
def run(ctx):
    D = ctx.D; y25 = [m for m in ctx.complete if m.startswith("2025")]; b25 = ctx.BIO517[y25].sum(axis=1, min_count=6); y26 = [m for m in ctx.complete if m.startswith("2026")]
    pair = [(m, "2025-" + m[5:]) for m in y26]; a = ctx.BIO517[[p[0] for p in pair]].sum(axis=1, min_count=len(pair)); b = ctx.BIO517[[p[1] for p in pair]].sum(axis=1, min_count=len(pair))
    o = pd.DataFrame(index=D.index); o["bio_5_17_2025"] = b25; o["per_1000_pop"] = np.where(ctx.eligible_rate & ~ctx.truncated, b25 / D.estimated_2025_population * 1000, np.nan); o["yoy_same_months"] = a / b - 1
    o["percentile"] = o.per_1000_pop.rank(pct=True) * 100; camps = ctx.camps; per = {}
    for dk in D.index:
        r = o.loc[dk]; lst = [] if camps.empty else camps[camps.district_key == dk].head(8)
        lst = [] if camps.empty else [{"school": x.school_name, "pin": x.pin, "students": int(x.students), "km_to_nearest_centre": float(x.km_to_nearest_centre), "lat": float(x.lat), "lon": float(x.lon)} for x in lst.itertuples()]
        per[dk] = {"proxy_bio_updates_5_17_per_1000_pop_2025": None if pd.isna(r.per_1000_pop) else float(r.per_1000_pop), "proxy_percentile": None if pd.isna(r.percentile) else round(float(r.percentile), 1), "bio_updates_5_17_2025": None if pd.isna(r.bio_5_17_2025) else float(r.bio_5_17_2025),
                   "yoy_same_months": None if pd.isna(r.yoy_same_months) else float(r.yoy_same_months), "shortfall_flag": bool(pd.notna(r.percentile) and r.percentile <= 10), "camp_candidates": lst,
                   "large_schools_far_from_centre": None if pd.isna(D.loc[dk, "large_schools_far_from_centre"]) else int(D.loc[dk, "large_schools_far_from_centre"]), "students_in_far_large_schools": None if pd.isna(D.loc[dk, "students_in_far_large_schools"]) else int(D.loc[dk, "students_in_far_large_schools"]),
                   "limits": "Proxy only: update bands are 5-17 and 17+, MBU ages (5 and 15) cannot be isolated, and population is a rural-village estimate. Needs single-year age populations (Census C-13) and UIDAI MBU counts."}
    return {"per_district": per, "table": o}
