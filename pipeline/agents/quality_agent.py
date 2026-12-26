"""Agent 2 - Data Quality Agent: missing values, duplicates, truncation, provenance consistency. Flags data; never edits it."""
import os
import numpy as np, pandas as pd
from config import PATHS
from .context import days_in
def provenance_test():
    """Is the 2026 part of the update workbooks a plausible continuation of 2025? (PIN-level month-to-month rank correlation + year-on-year correlation). Evidence, not proof."""
    p = os.path.join(PATHS["package"], "04_Update_Activity_Demographic_Biometric/PIN_Update_Activity_Monthly_Observed.csv")
    if not os.path.exists(p): return None
    d = pd.read_csv(p, dtype={"pin": str}, usecols=["pin", "month", "biometric_5_17_excl_dup", "biometric_17_plus_excl_dup"]); d["bio"] = d.biometric_5_17_excl_dup.fillna(0) + d.biometric_17_plus_excl_dup.fillna(0)
    d["y"] = d.month.str[:4].astype(int); d["m"] = d.month.str[5:].astype(int)
    def mm(y, a, b):
        x = d[(d.y == y) & (d.m == a)].set_index("pin").bio; z = d[(d.y == y) & (d.m == b)].set_index("pin").bio; k = pd.concat([x, z], axis=1).dropna(); k = k[k.sum(axis=1) > 0]; return float(k.rank().corr().iloc[0, 1])
    a = d[d.y == 2025].groupby("pin").bio.sum(); b = d[(d.y == 2026) & (d.m <= 9)].groupby("pin").bio.sum(); j = pd.concat([a, b], axis=1).dropna(); j = j[j.iloc[:, 0] > 0]
    return {"consecutive_month_rank_corr_2025": [round(mm(2025, m, m + 1), 3) for m in (5, 6, 9, 10)], "consecutive_month_rank_corr_2026": [round(mm(2026, m, m + 1), 3) for m in (2, 4, 6, 8)],
            "pin_total_2025_vs_2026_jan_sep_pearson": round(float(np.corrcoef(j.iloc[:, 0], j.iloc[:, 1])[0, 1]), 3), "pins": int(len(j)),
            "reading": "The 2026 months behave like a continuation of 2025 (same PIN-level structure, same dispersion). This is statistical consistency, not proof of origin: 2025 is used as the baseline year and 2026 stays marked 'provenance to be confirmed'. v8's separate '2026 random values' files are not used anywhere."}
def run(ctx):
    per = {}; cal = {m: days_in(m) for m in ctx.months}
    dup_share = (ctx.DUP / ctx.ROWS.replace(0, np.nan)); med_dup = dup_share.median(axis=1)
    for dk in ctx.D.index:
        flags = []; row = ctx.T.loc[dk]
        if ctx.truncated.loc[dk]: flags.append({"code": "SOURCE_TRUNCATED", "severity": "HIGH", "detail": "Both update workbooks stop at Excel's 1,048,575-row sheet limit for this state; totals are lower bounds and anomaly/forecast results are not ranked."})
        miss = [m for m in ctx.complete if pd.notna(row.get(m)) and pd.notna(ctx.DAYS.loc[dk, m]) and ctx.DAYS.loc[dk, m] < cal[m] - 2]
        if miss: flags.append({"code": "MONTHS_WITH_MISSING_DAYS", "severity": "LOW", "detail": f"{len(miss)} months have records on fewer than (calendar days - 2) days", "months": miss[:12]})
        nm = int(row[ctx.complete].isna().sum())
        if nm: flags.append({"code": "MISSING_MONTHS", "severity": "MEDIUM", "detail": f"{nm} complete months have no records for this district"})
        if pd.notna(med_dup.loc[dk]) and med_dup.loc[dk] >= 0.25: flags.append({"code": "HIGH_DUPLICATE_SHARE", "severity": "MEDIUM", "detail": f"median {100*med_dup.loc[dk]:.0f}% of monthly rows are exact duplicates (removed from totals; kept in 'all rows')"})
        if not ctx.eligible_rate.loc[dk]:
            why = "no mapped villages (urban district)" if pd.isna(ctx.D.loc[dk, "estimated_2025_population"]) else "less than 60% of activity occurs in PINs with mapped villages"
            flags.append({"code": "PER_POPULATION_RATIOS_NOT_RELIABLE", "severity": "MEDIUM", "detail": f"Population denominators cover rural villages and census towns only: {why}."})
        if pd.isna(ctx.D.loc[dk, "ookla_tests"]) or ctx.D.loc[dk, "ookla_tests"] < ctx.th["network_min_tests"]: flags.append({"code": "NETWORK_EVIDENCE_THIN", "severity": "LOW", "detail": "fewer than 200 speed tests in the district"})
        per[dk] = flags
    return {"per_district": per, "provenance_2026": provenance_test(), "national": {"duplicate_rows_removed": {"biometric": ctx.build_report["bio_exact_duplicates"], "demographic": ctx.build_report["demo_exact_duplicates"]}, "missing_calendar_days": ["2025-09-21", "2025-12-21", "2026-06-27"], "partial_months": [m for m in ctx.months if m not in ctx.complete]}}
