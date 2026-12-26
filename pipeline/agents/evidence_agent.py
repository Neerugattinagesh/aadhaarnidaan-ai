"""Agent 10 - Evidence Agent: tests candidate explanations for each statistically unusual drop and scores them transparently.
confidence = sum(weight x support) / sum(weight of ALL items); evidence_completeness = sum(weight of AVAILABLE items) / sum(weight of all items).
Missing evidence therefore lowers the ceiling of what can be claimed. Verdicts: SUPPORTED >= 0.60, PLAUSIBLE >= 0.35, WEAK below; INSUFFICIENT_EVIDENCE when completeness < 0.50."""
import os
import numpy as np, pandas as pd
from config import PATHS
from .context import days_in
def load_weather():
    p = PATHS["weather_csv"]
    if not os.path.exists(p): return None
    w = pd.read_csv(p); need = {"district_key", "month", "precip_mm", "tmax_mean_c"}
    return w if need <= set(w.columns) else None
def item(label, weight, available, support=None, detail="", basis="OBSERVED"):
    return {"label": label, "weight": weight, "available": bool(available), "support": None if (not available or support is None) else float(np.clip(support, 0, 1)), "detail": detail, "basis": basis}
def score(items, th):
    tw = sum(i["weight"] for i in items); aw = sum(i["weight"] for i in items if i["available"]); conf = sum(i["weight"] * (i["support"] or 0) for i in items if i["available"]) / tw if tw else 0; comp = aw / tw if tw else 0
    verdict = "INSUFFICIENT_EVIDENCE" if comp < th["min_evidence_completeness"] else "SUPPORTED" if conf >= th["hypothesis_supported"] else "PLAUSIBLE" if conf >= th["hypothesis_plausible"] else "WEAK"
    return round(conf, 3), round(comp, 3), verdict
def weather_items(w, dk, month):
    if w is None: return [item("Rainfall anomaly in the month", .6, False, detail="no weather data loaded (run scripts/fetch-weather.py)"), item("Temperature extreme in the month", .4, False, detail="no weather data loaded")]
    d = w[w.district_key == dk]; cur = d[d.month == month]; hist = d[(d.month.str[5:] == month[5:]) & (d.month != month)]
    if cur.empty or len(hist) < 3: return [item("Rainfall anomaly in the month", .6, False, detail="fewer than 3 prior years of weather for this district"), item("Temperature extreme in the month", .4, False, detail="fewer than 3 prior years")]
    pr = float(cur.precip_mm.iloc[0]); pm = float(hist.precip_mm.mean()); ps = float(hist.precip_mm.std() or 1); tx = float(cur.tmax_mean_c.iloc[0]); tm = float(hist.tmax_mean_c.mean()); ts = float(hist.tmax_mean_c.std() or 1)
    return [item("Rainfall anomaly in the month", .6, True, (pr - pm) / ps / 2.0, f"{pr:.0f} mm vs same-month mean {pm:.0f} mm", "OBSERVED"), item("Temperature extreme in the month", .4, True, abs(tx - tm) / ts / 2.0, f"mean max {tx:.1f} C vs {tm:.1f} C", "OBSERVED")]
def load_pin_monthly():
    p = os.path.join(PATHS["build"], "pin_monthly.csv")
    if not os.path.exists(p): return None
    pm = pd.read_csv(p, dtype={"pin": str})
    return pm.pivot_table(index=["pin", "district_key"], columns="month", values="total", aggfunc="sum").fillna(0)
def remap_items(P, dk, month, prev, names):
    """Did this district's fall reappear under the same PINs in other districts (district reorganisation / PIN re-mapping)?"""
    lab = "Same PINs' activity reappeared under other districts that month"
    if P is None or month not in P.columns or not prev: return [item(lab, 1.0, False, detail="PIN-level activity not loaded")]
    try: own = P.xs(dk, level="district_key")
    except KeyError: return [item(lab, 1.0, False, detail="no PIN rows for this district")]
    pins = own.index[own[prev].mean(axis=1) > 0]; base = float(own.loc[pins, prev].mean(axis=1).sum()); now = float(own.loc[pins, month].sum()); lost = base - now
    if lost <= 0: return [item(lab, 1.0, True, 0, "the district's PINs did not lose activity")]
    oth = P[P.index.get_level_values(0).isin(pins) & (P.index.get_level_values(1) != dk)]
    gain_by = (oth[month] - oth[prev].mean(axis=1)).groupby(level=1).sum().sort_values(ascending=False); gained = float(gain_by.clip(lower=0).sum())
    top = ", ".join(f"{names.get(k, k)} (+{v:,.0f})" for k, v in gain_by.head(3).items() if v > 0)
    return [item(lab, 1.0, True, gained / lost, f"{gained:,.0f} of the {lost:,.0f} updates this district's PINs lost reappear under other districts" + (f": {top}" if top else ""), "OBSERVED")]
def run(ctx, anomalies, quality, infra, migration):
    th = ctx.th; nat = {a["month"]: a["change_pct_vs_trailing"] for a in anomalies["national"]["series"]}; w = load_weather(); c = ctx.complete; last12 = set(c[-12:]); out = {}
    dup_share = ctx.DUP / ctx.ROWS.replace(0, np.nan); med_dup = dup_share.median(axis=1)
    P = load_pin_monthly(); names = dict(zip(ctx.D.index, ctx.D.district))
    for dk, alist in anomalies["per_district"].items():
        res = []
        for a in alist:
            if a["kind"] != "DROP" or a["month"] not in last12: continue
            if not (a["statistically_unusual"] or a["severity"] in ("MEDIUM", "HIGH")):
                res.append({**a, "investigated": False, "note": "Drop of 25% or more but within this district's normal month-to-month variation (not statistically unusual)."}); continue
            m = a["month"]; chg = a["change_pct"]; nd = nat.get(m); py = f"{int(m[:4])-1}-{m[5:]}"; npy = nat.get(py); cal = days_in(m); dd = ctx.DAYS.loc[dk, m]; rows = ctx.ROWS.loc[dk]; i = c.index(m); H = []
            H.append(("NATIONAL", "National or seasonal pattern", [item("National total moved the same way that month", .5, nd is not None, 0 if (nd is None or nd >= 0) else min(1, -nd / max(-chg, 1e-9)), f"national {nd:+.1f}% vs district {chg:+.1f}%" if nd is not None else ""),
                item("Same calendar month also fell nationally last year", .3, npy is not None, None if npy is None else (1 if npy <= -10 else 0), f"national change in {py}: {npy:+.1f}%" if npy is not None else "needs a baseline for the same month last year"),
                item("District drop close to the national drop", .2, a["vs_national_pp"] is not None, None if a["vs_national_pp"] is None else 1 - abs(a["vs_national_pp"]) / 25, f"{a['vs_national_pp']:+.1f} percentage points apart" if a["vs_national_pp"] is not None else "")]))
            base_rows = rows.iloc[max(0, i - 3):i].mean(); row_drop = 1 - rows.iloc[i] / base_rows if base_rows else np.nan; bT = ctx.T.loc[dk, c].iloc[max(0, i - 3):i].mean(); cpr = (a["value"] / max(rows.iloc[i], 1)) / (bT / max(base_rows, 1)) - 1 if base_rows else np.nan
            H.append(("DATA", "Data artefact (missing, duplicated or truncated records)", [item("Source data truncated for this state", .4, True, 1 if ctx.truncated.loc[dk] else 0, "Excel row-limit truncation" if ctx.truncated.loc[dk] else "no truncation flag"),
                item("Fewer days with records than the calendar", .25, pd.notna(dd), None if pd.isna(dd) else max(0, cal - dd) / 4, f"{int(dd)} of {cal} days with records" if pd.notna(dd) else ""),
                item("Exact-duplicate share changed abruptly", .2, pd.notna(dup_share.loc[dk, m]) and pd.notna(med_dup.loc[dk]), None if pd.isna(dup_share.loc[dk, m]) else (dup_share.loc[dk, m] - med_dup.loc[dk]) / 0.25, f"{100*dup_share.loc[dk, m]:.0f}% vs usual {100*med_dup.loc[dk]:.0f}%" if pd.notna(dup_share.loc[dk, m]) else ""),
                item("Record count fell while counts per record held steady", .15, pd.notna(row_drop), None if pd.isna(row_drop) else (1 if (row_drop >= .25 and abs(cpr) <= .10) else .5 if row_drop >= .25 else 0), f"records {-100*row_drop:+.0f}%, counts per record {100*cpr:+.0f}%" if pd.notna(row_drop) else "")]))
            H.append(("REMAP", "Records moved to other districts (PIN re-mapping, not lost access)", remap_items(P, dk, m, c[max(0, i - 3):i], names)))
            H.append(("WEATHER", "Weather disruption (rainfall or temperature extreme)", weather_items(w, dk, m)))
            inf = infra[dk]["metrics"]; npct = inf.get("network_download_percentile"); cpct = inf.get("centre_share_percentile")
            H.append(("INFRA", "Network or centre-capacity constraint", [item("District network speed in the lowest decile", .35, npct is not None, None if npct is None else (1 if npct <= th["network_low_percentile"] else .5 if npct <= 25 else 0), f"download percentile {npct:.0f}" if npct is not None else "", "OBSERVED"),
                item("Few active PINs have a listed centre", .35, cpct is not None, None if cpct is None else (1 if cpct <= th["centre_low_percentile"] else .5 if cpct <= 40 else 0), f"centre-coverage percentile {cpct:.0f}" if cpct is not None else "", "OBSERVED"),
                item("Drop persists for two or more months", .30, True, 1 if a["consecutive_drop_months"] >= 2 else 0, f"{a['consecutive_drop_months']} consecutive months")]))
            mg = migration[dk]; mp = mg["state_migrant_volume_percentile"]; d2 = mg.get("district_2011"); dp = d2["percentile"] if d2 else None
            H.append(("MIGRATION", "Migration or seasonal movement (Census 2011 context)", [
                item("State is in the upper range of recent migrant volume (Census 2011 D-13)", .15, mp is not None, None if mp is None else (1 if mp >= 75 else .5 if mp >= 50 else 0), f"state percentile {mp:.0f}" if mp is not None else "", "STATE_LEVEL_CONTEXT"),
                item("District's recent-migrant rate (0-9 years before 2011) in the upper range", .25, dp is not None, None if dp is None else (1 if dp >= 75 else .5 if dp >= 50 else 0), f"{d2['recent_migrants_per_1000']:.0f} per 1,000, district percentile {dp:.0f} ({d2['reliability']})" if dp is not None else "no district figure (not mapped to a 2011 district)", "CENSUS_2011_DISTRICT"),
                item("Current address-change or migration data", .6, False, detail="not in the supplied data")]))
            H.append(("POLICY", "Scheme rollout, camp or enrolment-drive effect", [item("Scheme / DBT rollout calendar for the district", .6, False, detail="dataset pending"), item("Enrolment or update camp calendar", .4, False, detail="dataset pending")]))
            ncent = ctx.D.loc[dk, "centres"]
            H.append(("SERVICE", "Service disruption at centres", [item("Centre uptime / transaction failure logs", .6, False, detail="not in the supplied data"), item("District has no listed centre", .4, True, 1 if (pd.isna(ncent) or ncent == 0) else 0, f"{0 if pd.isna(ncent) else int(ncent)} centres listed", "OBSERVED")]))
            hyp = []
            for hid, name, items in H:
                conf, comp, verdict = score(items, th); hyp.append({"id": hid, "name": name, "confidence": conf, "evidence_completeness": comp, "verdict": verdict, "items": items})
            ok = [h for h in hyp if h["verdict"] in ("SUPPORTED", "PLAUSIBLE")]; best = max(ok, key=lambda h: h["confidence"]) if ok else None
            res.append({**a, "investigated": True, "hypotheses": hyp, "best_explanation": None if best is None else {"id": best["id"], "name": best["name"], "confidence": best["confidence"], "verdict": best["verdict"]},
                        "outcome": "EXPLAINED_BY_EVIDENCE" if best else "UNEXPLAINED_MANUAL_REVIEW", "weather_available": w is not None})
        out[dk] = res
    return {"per_district": out}
