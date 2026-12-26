"""Agent 5 - Anomaly Agent: unusual monthly drops/surges. Rule from the report: drop >= 25% vs trailing average, plus a robust z-score on the
district's own history after removing the national common movement. Finds anomalies only; explaining them is the Evidence Agent's job."""
import numpy as np, pandas as pd
def run(ctx):
    th = ctx.th; k = th["trailing_months"]; c = ctx.complete; T = ctx.T[c]; N = ctx.N[c]; n = len(c)
    nb = pd.Series([N.iloc[max(0, i - k):i].mean() if i >= k else np.nan for i in range(n)], index=c); nat_drop = (N / nb - 1) * 100
    res = {}
    for dk in ctx.D.index:
        r = T.loc[dk].astype(float); base = pd.Series([r.iloc[i - k:i].mean() if i >= k and r.iloc[i - k:i].notna().sum() >= th["min_history_months"] else np.nan for i in range(n)], index=c)
        with np.errstate(divide="ignore", invalid="ignore"): rel = np.log(r / base) - np.log(N / nb)
        x = rel.dropna()
        if len(x) < 5: res[dk] = []; continue
        med = x.median(); mad = max(1.4826 * (x - med).abs().median(), 0.04); z = (rel - med) / mad; drop = (r / base - 1) * 100; out = []
        streak = 0
        for i, m in enumerate(c):
            if pd.isna(drop.iloc[i]): streak = 0; continue
            is_drop = drop.iloc[i] <= -th["anomaly_drop_pct"]; is_surge = drop.iloc[i] >= 50 and z.iloc[i] >= 2.5
            streak = streak + 1 if is_drop else 0
            if not (is_drop or is_surge): continue
            vs = float(drop.iloc[i] - nat_drop.iloc[i]) if pd.notna(nat_drop.iloc[i]) else None; scope = "COMMON_WITH_NATIONAL" if vs is not None and abs(vs) < th["common_mode_pp"] else "DISTRICT_SPECIFIC"
            stat_unusual = bool(z.iloc[i] <= th["anomaly_robust_z"]) if is_drop else bool(z.iloc[i] >= 2.5)
            sev = ("HIGH" if (drop.iloc[i] <= -40 and stat_unusual and scope == "DISTRICT_SPECIFIC") else "MEDIUM" if (stat_unusual and scope == "DISTRICT_SPECIFIC") else "LOW") if is_drop else "LOW"
            out.append({"month": m, "kind": "DROP" if is_drop else "SURGE", "value": float(r.iloc[i]), "trailing_mean": float(base.iloc[i]), "change_pct": float(drop.iloc[i]), "national_change_pct": float(nat_drop.iloc[i]) if pd.notna(nat_drop.iloc[i]) else None,
                        "vs_national_pp": vs, "robust_z": float(z.iloc[i]), "statistically_unusual": stat_unusual, "scope": scope, "severity": sev, "consecutive_drop_months": int(streak) if is_drop else 0, "data_incomplete": bool(ctx.truncated.loc[dk])})
        res[dk] = out
    nat = [{"month": m, "change_pct_vs_trailing": float(nat_drop[m])} for m in c if pd.notna(nat_drop[m])]
    return {"per_district": res, "national": {"series": nat, "rule": f"drop >= {th['anomaly_drop_pct']}% vs trailing {k}-month mean; robust z <= {th['anomaly_robust_z']} after removing the national movement"}}
