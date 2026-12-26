"""Agent 4 - Trend Agent: historical trends - year-on-year, recent slope, seasonality (national)."""
import numpy as np, pandas as pd
def run(ctx):
    T = ctx.T; c = ctx.complete; y25 = [m for m in c if m.startswith("2025")]; y26 = [m for m in c if m.startswith("2026")]; pairs = [(m, "2025-" + m[5:]) for m in y26 if "2025-" + m[5:] in c]
    nat_yoy = float(ctx.N[[a for a, b in pairs]].sum() / ctx.N[[b for a, b in pairs]].sum() - 1) if pairs else None
    out = {}
    for dk in ctx.D.index:
        r = T.loc[dk]; a = r[[p[0] for p in pairs]].sum(min_count=len(pairs)) if pairs else np.nan; b = r[[p[1] for p in pairs]].sum(min_count=len(pairs)) if pairs else np.nan
        yoy = float(a / b - 1) if pd.notna(a) and pd.notna(b) and b > 0 else None
        last6 = r[c[-6:]].astype(float); slope = None
        if last6.notna().sum() >= 5 and last6.mean() > 0: slope = float(np.polyfit(np.arange(len(last6))[last6.notna().values], last6.dropna().values, 1)[0] / last6.mean())
        out[dk] = {"yoy_change_same_months": yoy, "yoy_vs_national_pp": (yoy - nat_yoy) * 100 if yoy is not None and nat_yoy is not None else None, "slope_last6_per_month_pct_of_mean": None if slope is None else slope * 100,
                   "updates_2025": None if pd.isna(r[y25].sum(min_count=len(y25))) else float(r[y25].sum()), "months_compared_yoy": len(pairs)}
    nat = pd.DataFrame({"month": ctx.complete, "total_updates": [float(ctx.N[m]) for m in ctx.complete]}); nat["vs_previous_month_pct"] = nat.total_updates.pct_change() * 100
    base = nat[nat.month.str.startswith("2025")].total_updates.mean(); nat["seasonal_index_vs_2025_mean"] = nat.total_updates / base
    return {"per_district": out, "national": {"series": nat.to_dict("records"), "yoy_change_same_months": nat_yoy, "yoy_months": [a for a, b in pairs]}}
