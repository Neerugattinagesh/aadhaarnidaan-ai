"""Orchestrator: runs the eleven agents in order, combines their output into one dossier per district, computes the District Coverage Risk Index (DCRI).
DCRI is a PRIORITISATION score (0-100, higher = look sooner). It is not a measurement of Aadhaar coverage and it never replaces human judgement."""
import os, re, json, datetime
import numpy as np, pandas as pd
from config import PATHS, THRESHOLDS, DCRI_WEIGHTS, PARTIAL_MONTHS, TRUNCATED_STATES
from agents.context import Context, jsonable
from agents import data_agent, quality_agent, pattern_agent, trend_agent, anomaly_agent, migration_agent, infrastructure_agent, child_mbu_agent, prediction_agent, evidence_agent, policy_agent
VERSION = "9.0.0"
def pct_less(s):
    v = s.dropna().values; return s.map(lambda x: float((v < x).mean() * 100) if pd.notna(x) else np.nan)
def fname(dk): return dk.replace("|", "__") + ".json"
def tier(x): return "CRITICAL" if x >= 75 else "HIGH" if x >= 60 else "MODERATE" if x >= 40 else "LOW"

def camp_decision(cm, inf, centres):
    """MBU camp rule (conditions A-D of the brief). Demand signal: shortfall flag, or a 5-17 biometric update rate in the lowest national quarter.
    Access gap: 20%+ of students in large schools are far from a listed centre, or thin centre coverage. No centre information -> condition D."""
    im = (inf or {}).get("metrics", {}) or {}
    share = im.get("far_students_share"); pct = cm.get("proxy_percentile")
    demand = bool(cm.get("shortfall_flag")) or (pct is not None and pct <= 25)
    gap = (share is not None and share >= 0.2) or bool((inf or {}).get("centre_coverage_thin"))
    no_info = im.get("centres") is None and centres is None
    if no_info: code, text = "D", "Centre information is unavailable, so access cannot be verified (this is not the same as having no centres)."
    elif gap and demand: code, text = "A", "Possible outstanding demand and a distance or coverage gap: consider school-based MBU camps, starting with the largest schools far from a centre."
    elif demand: code, text = "B", "Possible outstanding demand but centres appear reachable: do not add a camp automatically. Check awareness, appointment availability and centre capacity; prefer school awareness and coordination if access is shown."
    elif not gap: code, text = "C", "The update rate is not low and centres appear reachable, so extra camps do not look necessary on this evidence."
    else: code, text = "E", "The update rate is not low, but a share of students in large schools is far from a centre: a targeted camp at those schools only may help."
    return {"code": code, "demand_signal": demand, "access_gap": gap, "text": text, "rule": "demand = shortfall flag or 5-17 update rate in the lowest national quarter; gap = 20%+ of students in large schools far from a centre, or thin centre coverage"}

def compute_dcri(ctx, pat, inf, ch, fc, an):
    D = ctx.D; ok = ~ctx.truncated; t = inf["table"]; C = pd.DataFrame(index=D.index)
    a1 = pct_less((1 - t.pins_with_centre_share).where(ok)); a2 = pct_less(t.far_students_share.where(ok)); C["access"] = np.where(a1.notna() & a2.notna(), .6 * a1 + .4 * a2, a1.fillna(a2))
    C["structural_activity"] = pct_less((-pat["per_district"].updates_per_1000_pop_2025).where(ok))
    recent = set(ctx.complete[-12:])
    burden = pd.Series({dk: sum({"HIGH": 3, "MEDIUM": 2}.get(a["severity"], 0) for a in lst if a["kind"] == "DROP" and a["scope"] == "DISTRICT_SPECIFIC" and a["statistically_unusual"] and a["month"] in recent) for dk, lst in an["per_district"].items()}); burden[~ok.reindex(burden.index)] = np.nan
    C["instability"] = pct_less(burden.reindex(D.index)); C["forecast"] = pct_less(pd.Series({dk: -v["mean_change_vs_trailing_3m_pct"] if v.get("available") else np.nan for dk, v in fc["per_district"].items()}).reindex(D.index).where(ok))
    n1 = pct_less((-t.network_download_mbps).where(ok)); n2 = pct_less(t.network_share_tiles_below_10mbps.where(ok)); C["network"] = np.where(n1.notna() & n2.notna(), .6 * n1 + .4 * n2, n1.fillna(n2))
    C["child_mbu"] = pct_less((-ch["table"].per_1000_pop).where(ok))
    W = pd.Series(DCRI_WEIGHTS); avail = C.notna(); num = (C.fillna(0) * W).sum(axis=1); den = (avail * W).sum(axis=1); score = (num / den).where(avail.sum(axis=1) >= 3)
    return C, score, avail.sum(axis=1), burden
def secc_block(SC, dk):
    if not len(SC) or dk not in SC.index: return {"available": False, "reason": "No 2011 census district could be linked to this district."}
    r = SC.loc[dk]; rel = r.secc_reliability
    if rel == "MIXED_NOT_USED": return {"available": False, "reason": "This district was formed from parts of several 2011 districts, so the 2011 socio-economic figures cannot be assigned to it without guessing.", "parent_census_district": r.secc_parent_census_district}
    vals = {k: (None if pd.isna(r[k]) else float(r[k])) for k in SC.columns if k.startswith("secc_") and k not in ("secc_parent_census_district", "secc_reliability", "secc_parent_villages_share", "secc_parent_split_share")}
    return {"available": True, "reliability": rel, "parent_census_district": r.secc_parent_census_district, "parent_villages_share": float(r.secc_parent_villages_share), "parent_split_share": float(r.secc_parent_split_share), "values": vals,
            "reading": "SECC 2011-12 (rural + urban), a context layer only; it is not part of the priority score." + (" These numbers describe the older, larger 2011 district this one was split from." if rel == "PARENT_AREA" else ""), "source": "SHRUG v2.2, Development Data Lab (CC BY-NC-SA 4.0, non-commercial)"}
FLAG_TEXT = {"ADULT_ENROLMENT_HIGH": "New enrolments aged 18+ are unusually high for the population", "CHILD_0_5_ENROLMENT_HIGH": "New enrolments aged 0-5 are unusually high for the estimated child population", "TOTAL_ENROLMENT_HIGH": "Total new enrolments are unusually high for the population",
             "ENROLMENT_CONCENTRATED_IN_FEW_PINS": "A large share of enrolments comes from just three PIN codes", "ONE_MONTH_SPIKE": "One month has at least three times the usual monthly enrolments", "HIGH_EXACT_DUPLICATE_SHARE": "A high share of enrolment records are exact duplicates"}
def nz(v): return None if (v is None or (isinstance(v, float) and np.isnan(v))) else (float(v) if isinstance(v, (int, float, np.integer, np.floating)) else v)
def enrol_blocks(ER, SC, r, dk):
    pop = {"census_2011_population_mapped": nz(r.census2011_population_mapped), "estimated_2025_population": nz(r.estimated_2025_population), "estimated_2025_age_0_6": nz(r.estimated_2025_age_0_6 if r.estimated_2025_age_0_6 > 0 else r.derived_2025_age_0_6), "age_0_6_basis": ("ESTIMATE" if r.estimated_2025_age_0_6 > 0 else ("DERIVED_ALLOCATION (source estimate missing)" if r.derived_2025_age_0_6 > 0 else "NOT_AVAILABLE")), "secc_population_2011_12": None, "population_coverage_vs_secc": None, "state": None,
           "holders_in_district": {"available": False, "reason": "No Aadhaar-holder count exists below state level in the supplied data, and one cannot be derived without inventing it. UIDAI's own district saturation figures would fill this."},
           "note": "Census 2011 and 2025-estimate figures cover rural villages and census towns only (statutory towns are missing), so they under-count city districts. 2025 values are estimates."}
    if len(SC) and dk in SC.index and SC.loc[dk, "secc_reliability"] == "DIRECT" and pd.notna(SC.loc[dk, "secc_population"]): pop["secc_population_2011_12"] = float(SC.loc[dk, "secc_population"])
    er = None
    if len(ER) and dk in ER.index:
        e = ER.loc[dk]; pop["population_coverage_vs_secc"] = nz(e.population_coverage_vs_secc)
        if pd.notna(e.state_projected_population_2025): pop["state"] = {"name": r.state, "projected_population_2025": nz(e.state_projected_population_2025), "aadhaar_holders_estimated_live": nz(e.state_estimated_holders_live), "penetration_pct": nz(e.state_penetration_pct), "as_of": "2026-02-28", "source": "UIDAI State/UT-wise Aadhaar saturation report (published estimate; counted by current address; can exceed 100%)"}
        flags = [f for f in str(e["flags"]).split(";") if f and f != "nan"]
        er = {"level": e.review_level, "window": "last 12 complete months", "denominator_check": e.denominator_check, "enrolments": {"total": nz(e.enrol_total), "age_0_5": nz(e.enrol_0_5), "age_5_17": nz(e.enrol_5_17), "age_18_plus": nz(e.enrol_18p)},
              "per_1000": {"total_per_1000_estimated_population": nz(e.total_per_1000_pop), "age_18_plus_per_1000_estimated_population": nz(e.adult_18p_per_1000_pop), "age_0_5_per_1000_estimated_age_0_6": nz(e.child_0_5_per_1000_age0_6), "total_vs_india_median": nz(e.total_per_1000_pop_vs_median), "adult_vs_india_median": nz(e.adult_18p_per_1000_pop_vs_median), "percentile_among_districts": nz(e.pct_total)},
              "concentration": {"active_pins": nz(e.active_pins), "top3_pin_share": nz(e.top3_pin_share), "peak_month": nz(e.peak_month), "peak_month_ratio": nz(e.peak_month_ratio), "exact_duplicate_row_share": nz(e.exact_duplicate_row_share)},
              "flags": [{"code": f, "text": FLAG_TEXT.get(f, f)} for f in flags], "state_saturation_context": e.adult_flag_saturation_context,
              "state_enrolment_per_1000_projected_pop": nz(e.state_enrol_per_1000_projected_pop),
              "reading": "A review-queue signal, not a finding of fake or duplicate Aadhaars. High enrolment has ordinary causes: births, backlog clearing, camps, school drives, in-migration, or a population estimate that is too low. Testing for fake or duplicate Aadhaars needs UIDAI's own checks (biometric de-duplication, operator rejection and re-enrolment records, demographic mismatches), which are not in the supplied data.",
              "possible_ordinary_explanations": ["Births and early-childhood enrolment drives", "Backlog clearing where state saturation is still low", "School or camp campaigns", "Migration into the district", "Population estimate too low for this district"], "not_available": ["Operator-level and centre-level enrolment counts", "Rejection, re-enrolment and de-duplication results", "District-level Aadhaar holders"]}
    hf = {"available": False, "reason": "No mapped population for this district (it is mostly urban in the data), so population + new enrolment cannot be added up."}
    if len(ER) and dk in ER.index and pd.notna(ER.loc[dk, "formula_holders"]):
        e = ER.loc[dk]; hf = {"available": True, "estimated_holders": float(e.formula_holders), "population_2025_estimate": float(r.estimated_2025_population), "new_enrolments_total": float(e.enrol_all_months_total),
              "new_enrolments_by_age": {"age_0_5": nz(e.enrol_all_months_0_5), "age_5_17": nz(e.enrol_all_months_5_17), "age_18_plus": nz(e.enrol_all_months_18p)}, "enrolment_period": f"{e.enrol_all_first_month} to {e.enrol_all_last_month} (last month partial), exact duplicate rows removed",
              "evidence_class": "DERIVED_ESTIMATE (your definition: Aadhaar holders = population + new enrolment)",
              "caveats": ["Not a UIDAI count. Population is an estimate for rural villages and census towns only, so city districts are under-counted.", "Population already includes people who may hold Aadhaar, and the 2025 estimate may already include children born in 2025, so adding enrolments can double-count.", "Enrolments are new Aadhaar only: deaths, deactivations and migration are not subtracted."],
              "state_check": ({"state": r.state, "sum_of_district_formula": float(e.state_formula_sum), "districts_in_sum": int(e.state_formula_n), "districts_in_state": int(e.state_n), "uidai_estimated_live_holders": nz(e.state_estimated_holders_live), "formula_as_share_of_uidai": (float(e.state_formula_sum / e.state_estimated_holders_live) if pd.notna(e.state_estimated_holders_live) and e.state_estimated_holders_live else None)})}
    pop["holders_formula"] = hf
    return pop, er
def run_all(out_dir=None, build_dir=None, verbose=True):
    out_dir = out_dir or PATHS["out"]; os.makedirs(os.path.join(out_dir, "districts"), exist_ok=True); log = (lambda *a: print(*a, flush=True)) if verbose else (lambda *a: None)
    ctx = Context(build_dir); D = ctx.D; steps = {}
    steps["data"] = data_agent.run(ctx); steps["quality"] = quality_agent.run(ctx); steps["pattern"] = pattern_agent.run(ctx); steps["trend"] = trend_agent.run(ctx); steps["anomaly"] = anomaly_agent.run(ctx); steps["migration"] = migration_agent.run(ctx)
    steps["infrastructure"] = infrastructure_agent.run(ctx); steps["child_mbu"] = child_mbu_agent.run(ctx); log("agents 1-8 done"); steps["prediction"] = prediction_agent.run(ctx); log("prediction done", steps["prediction"]["national"]["method"])
    steps["evidence"] = evidence_agent.run(ctx, steps["anomaly"], steps["quality"], steps["infrastructure"]["per_district"], steps["migration"]["per_district"]); log("evidence done")
    C, score, ncomp, burden = compute_dcri(ctx, steps["pattern"], steps["infrastructure"], steps["child_mbu"], steps["prediction"], steps["anomaly"])
    ranked = score.notna() & ~ctx.truncated; order = score.where(ranked).rank(ascending=False, method="first"); in_state = score.where(ranked).groupby(D.state).rank(ascending=False, method="first")
    parts = {}; idx = []; pat = steps["pattern"]["per_district"]; mpiv = ctx.M.set_index(["district_key", "month"]); em = ctx.EM.set_index(["district_key", "month"]) if len(ctx.EM) else None
    base25 = ctx.T[[m for m in ctx.complete if m.startswith("2025")]].mean(axis=1); nat25 = ctx.N[[m for m in ctx.complete if m.startswith("2025")]].mean()
    for dk in D.index:
        comps = {k: (None if pd.isna(C.loc[dk, k]) else round(float(C.loc[dk, k]), 1)) for k in C.columns}
        contrib = {k: float(C.loc[dk, k] * DCRI_WEIGHTS[k]) for k in C.columns if pd.notna(C.loc[dk, k])}; drivers = [k for k, v in sorted(contrib.items(), key=lambda kv: -kv[1]) if C.loc[dk, k] >= 60][:3]
        qf = steps["quality"]["per_district"][dk]; high_q = any(f["severity"] == "HIGH" for f in qf); conf = "LOW" if (high_q or ncomp[dk] < 3) else ("HIGH" if ncomp[dk] >= 5 and len([f for f in qf if f["severity"] == "MEDIUM"]) == 0 else "MEDIUM")
        status = "NOT_RANKED_DATA_INCOMPLETE" if ctx.truncated.loc[dk] else ("NOT_RANKED_TOO_FEW_COMPONENTS" if ncomp[dk] < 3 else "RANKED")
        dc = {"score": None if status != "RANKED" else round(float(score[dk]), 1), "tier": None if status != "RANKED" else tier(score[dk]), "rank": None if status != "RANKED" else int(order[dk]), "rank_in_state": None if status != "RANKED" else int(in_state[dk]), "status": status, "components_available": int(ncomp[dk]), "components": comps, "weights": DCRI_WEIGHTS, "drivers": drivers, "data_confidence": conf,
              "reading": "Prioritisation score from six evidence components (percentile ranks across districts; components without data are left out and the weights renormalised). Not a measurement of Aadhaar coverage."}
        tl = []
        for m in ctx.months:
            row = mpiv.loc[(dk, m)] if (dk, m) in mpiv.index else None
            if row is None: tl.append({"month": m, "total": None, "bio": None, "demo": None, "partial": m in PARTIAL_MONTHS}); continue
            e = em.loc[(dk, m)] if (em is not None and (dk, m) in em.index) else None
            tl.append({"month": m, "total": None if pd.isna(row.total_updates) else float(row.total_updates), "bio": None if pd.isna(ctx.BIO.loc[dk, m]) else float(ctx.BIO.loc[dk, m]), "bio_5_17": None if pd.isna(row.bio_5_17) else float(row.bio_5_17), "bio_17p": None if pd.isna(row.bio_17p) else float(row.bio_17p), "demo_5_17": None if pd.isna(row.demo_5_17) else float(row.demo_5_17), "demo_17p": None if pd.isna(row.demo_17p) else float(row.demo_17p), "demo": None if pd.isna(ctx.DEMO.loc[dk, m]) else float(ctx.DEMO.loc[dk, m]), "partial": m in PARTIAL_MONTHS, "district_index": None if (pd.isna(row.total_updates) or not base25[dk]) else round(float(row.total_updates / base25[dk]) * 100, 1), "national_index": round(float(ctx.N[m] / nat25) * 100, 1) if m in ctx.N.index else None,
                       **({"enrol_0_5": float(e.enrol_0_5), "enrol_5_17": float(e.enrol_5_17), "enrol_18p": float(e.enrol_18p)} if e is not None else {})})
        fcd = steps["prediction"]["per_district"][dk]; parts[dk] = {"quality_flags": qf, "infrastructure": steps["infrastructure"]["per_district"][dk], "child_mbu": steps["child_mbu"]["per_district"][dk], "forecast": fcd, "anomalies": steps["evidence"]["per_district"][dk] + [a for a in steps["anomaly"]["per_district"][dk] if a["kind"] == "SURGE" and a["month"] in set(ctx.complete[-12:])]}
        parts[dk]["_dc"] = dc; parts[dk]["_tl"] = tl
    pol = policy_agent.run(ctx, parts)["per_district"]; log("policy done")
    bd = build_dir or PATHS["build"]; ex = lambda f: os.path.exists(os.path.join(bd, f)); TH = THRESHOLDS
    PM = pd.read_csv(os.path.join(bd, "pin_monthly.csv"), dtype={"pin": str}) if ex("pin_monthly.csv") else pd.DataFrame(); PP = pd.read_csv(os.path.join(bd, "pin_points.csv"), dtype={"pin": str}).set_index("pin") if ex("pin_points.csv") else pd.DataFrame()
    ER = pd.read_csv(os.path.join(bd, "enrolment_review.csv")).set_index("district_key") if ex("enrolment_review.csv") else pd.DataFrame()
    if len(ER):
        ER["formula_holders"] = D.estimated_2025_population.reindex(ER.index) + ER.enrol_all_months_total   # user-defined: population + new enrolment
        ER["state_formula_sum"] = ER.groupby("state").formula_holders.transform("sum"); ER["state_formula_n"] = ER.groupby("state").formula_holders.transform("count"); ER["state_n"] = ER.groupby("state").formula_holders.transform("size")
    CL = pd.read_csv(os.path.join(bd, "centres_linked.csv"), dtype={"pin": str}) if ex("centres_linked.csv") else pd.DataFrame(); SC = pd.read_csv(os.path.join(bd, "secc_district.csv")).set_index("district_key") if ex("secc_district.csv") else pd.DataFrame()
    XR = json.load(open(os.path.join(bd, "extras_report.json"))) if ex("extras_report.json") else {}
    last_m = ctx.complete[-1]; prev3 = ctx.complete[-4:-1]; rec12 = ctx.complete[-12:]; nat_chg = float((ctx.N[last_m] / ctx.N[prev3].mean() - 1) * 100)
    pin_tables = {}; pin_counts = {}
    if len(PM):
        PM = PM[PM.month.isin(ctx.complete)]; cen_by = CL.groupby(["district_key", "pin"]).size() if len(CL) else pd.Series(dtype=int)
        # Records moved: the same PIN's activity, per district, for the reference month and the 3 months before. When a PIN's
        # fall in one district reappears under other districts (district reorganisation, re-mapping), it is not an access problem.
        _w = PM[PM.month.isin(prev3 + [last_m])]
        PDK = _w.pivot_table(index=["pin", "district_key"], columns="month", values="total", aggfunc="sum").reindex(columns=prev3 + [last_m]).fillna(0)
        PDK = pd.DataFrame({"base": PDK[prev3].mean(axis=1), "now": PDK[last_m]})
        PTOT = PDK.groupby(level=0).sum(); dk_names = dict(zip(D.index, D.district))
        def moved_check(pin, dk, base, last):
            lost = base - last
            if lost <= 0 or pin not in PTOT.index: return None
            tb, tn = PTOT.at[pin, "base"], PTOT.at[pin, "now"]; gained = (tn - last) - (tb - base)
            # (a) most of the fall reappears elsewhere this month, or (b) the move happened earlier: most of the PIN's activity
            # is now filed under other districts and its combined total across districts shows no flagged fall
            chg_t = (tn / tb - 1) * 100 if tb > 0 else 0
            real_fall = chg_t <= -TH["pin_drop_review_pct"] and (chg_t - nat_chg) <= -TH["pin_vs_national_pp"]
            if not (gained >= TH.get("pin_moved_share", 0.6) * lost or (tn - last >= 0.5 * tn and tn > 0 and not real_fall)): return None
            o = PDK.loc[pin]; o = o[o.index != dk]; o = (o.now - o.base).sort_values(ascending=False)
            to = [{"district_key": k, "district": dk_names.get(k, k), "gain": round(float(v), 1)} for k, v in o.items() if v > 0][:3]
            return {"lost": round(float(lost), 1), "gained_elsewhere": round(float(max(gained, 0)), 1), "elsewhere_now": round(float(tn - last), 1), "combined_change_pct": round(float(chg_t), 1), "to": to or [{"district_key": k, "district": dk_names.get(k, k), "gain": round(float(v), 1)} for k, v in PDK.loc[pin].now.drop(dk, errors="ignore").sort_values(ascending=False).head(3).items() if v > 0]}
        for dk, g in PM.groupby("district_key"):
            piv = g.pivot_table(index="pin", columns="month", values="total", aggfunc="sum").reindex(columns=ctx.complete).fillna(0)   # a month with no record for a PIN = 0 recorded updates
            rows = []; trunc = bool(ctx.truncated.get(dk, False))
            for pin, r in piv.iterrows():
                mv = None
                base = float(r[prev3].mean()); last = float(r[last_m]); chg = (last / base - 1) * 100 if base >= TH["pin_min_volume"] else None
                if trunc: st = "NOT_ASSESSED_DATA_INCOMPLETE"
                elif chg is None: st = "LOW_VOLUME"
                elif chg <= -TH["pin_drop_review_pct"] and (chg - nat_chg) <= -TH["pin_vs_national_pp"] and (mv := moved_check(pin, dk, base, last)): st = "RECORDS_MOVED"
                elif chg <= -TH["pin_drop_high_pct"] and (chg - nat_chg) <= -TH["pin_vs_national_pp"]: st = "HIGH_PRIORITY"
                elif chg <= -TH["pin_drop_review_pct"] and (chg - nat_chg) <= -TH["pin_vs_national_pp"]: st = "REVIEW"
                elif chg >= TH["pin_surge_pct"]: st = "WATCH"
                else: st = "NORMAL"
                lat = lon = None
                if len(PP) and pin in PP.index: lat, lon = round(float(PP.loc[pin, "lat"]), 4), round(float(PP.loc[pin, "lon"]), 4)
                rows.append({"pin": pin, "series": [float(v) for v in r[rec12].values], "last": last, "trailing_3m_mean": round(base, 1), "change_pct": None if chg is None else round(chg, 1), "status": st, "centres": int(cen_by.get((dk, pin), 0)), "lat": lat, "lon": lon, "vol12": float(r[rec12].sum()),
                             **({"moved": mv} if st == "RECORDS_MOVED" else {})})
            order = {"HIGH_PRIORITY": 0, "REVIEW": 1, "RECORDS_MOVED": 2, "WATCH": 3, "NORMAL": 4, "LOW_VOLUME": 5, "NOT_ASSESSED_DATA_INCOMPLETE": 6}; rows.sort(key=lambda x: (order[x["status"]], -x["vol12"]))
            pin_counts[dk] = {"pins_total": len(rows), **{k.lower(): sum(1 for x in rows if x["status"] == k) for k in order}}
            pin_tables[dk] = {"months": rec12, "reference_month": last_m, "baseline_months": prev3, "national_change_pct": round(nat_chg, 1), "rows": rows[:80], "shown": min(80, len(rows)), **pin_counts[dk],
                              "reading": "Status compares the last complete month with the mean of the three months before it. A PIN is flagged only if it fell at least 10 points more than India did. 'Records moved' means most of a PIN's fall reappears under the same PIN in other districts (re-mapping, not lost access). A month with no record is counted as 0 recorded updates. PIN boundaries are not available, so points sit at the median school/centre location."}
    cen_groups = {k: g for k, g in CL.dropna(subset=["district_key"]).groupby("district_key")} if len(CL) else {}
    # ---- biometric update intelligence (UIDAI biometric master; bands 5-17 and 17+)
    pv = lambda c: ctx.M.pivot(index="district_key", columns="month", values=c).reindex(D.index).reindex(columns=ctx.months)
    B517, B17, BRW, BDP = ctx.BIO517, pv("bio_17p"), pv("bio_rows"), pv("bio_dup_rows"); m12 = ctx.complete[-12:]
    y26 = [m for m in ctx.complete if m.startswith("2026") and ("2025" + m[4:]) in ctx.complete]; y25 = ["2025" + m[4:] for m in y26]
    popb = D.estimated_2025_population.where(ctx.eligible_rate & ~ctx.truncated)
    BT = pd.DataFrame({"b517": B517[m12].sum(axis=1, min_count=1), "b17p": B17[m12].sum(axis=1, min_count=1)}); BT["total"] = BT[["b517", "b17p"]].sum(axis=1, min_count=1)
    BT["share"] = BT.total / ctx.T[m12].sum(axis=1, min_count=1); BT["p517"] = BT.b517 / popb * 1000; BT["p17p"] = BT.b17p / popb * 1000; BT["pct517"] = pct_less(BT.p517)
    cur = B517[y26].sum(axis=1, min_count=1) + B17[y26].sum(axis=1, min_count=1); old_ = B517[y25].sum(axis=1, min_count=1) + B17[y25].sum(axis=1, min_count=1); BT["yoy"] = ((cur / old_) - 1) * 100
    BT["dup"] = BDP[m12].sum(axis=1) / BRW[m12].sum(axis=1)
    bio_blocks = {}; bio_rows = []
    for dk in D.index:
        r_ = BT.loc[dk]; inc = bool(ctx.truncated.get(dk, False))
        bio_blocks[dk] = {"available": bool(pd.notna(r_.total)), "window_months": [m12[0], m12[-1]], "bio_5_17": nz(r_.b517), "bio_17_plus": nz(r_.b17p), "total": nz(r_.total), "share_of_all_updates": nz(r_.share),
                          "per_1000_estimated_population": {"age_5_17": nz(r_.p517), "age_17_plus": nz(r_.p17p)}, "percentile_5_17_among_districts": nz(r_.pct517), "yoy_same_months_pct": nz(r_.yoy), "yoy_months": [y26[0], y26[-1]] if y26 else None, "exact_duplicate_row_share": nz(r_.dup),
                          "incomplete_source": inc, "reading": ("The source sheet for this state is cut at Excel's row limit, so these are lower bounds and no rates are shown." if inc else "Counts are updates recorded with exact duplicate rows removed. Rates use the rural + census-town population estimate, so city districts are skipped. The 5-17 band mixes mandatory child updates with other updates; ages 5 and 15 cannot be separated.")}
        bio_rows.append({"key": dk, "state": D.loc[dk, "state"], "district": D.loc[dk, "district"], "b517": nz(r_.b517), "b17p": nz(r_.b17p), "total": nz(r_.total), "share": nz(r_.share), "p517": nz(r_.p517), "p17p": nz(r_.p17p), "pct517": nz(r_.pct517), "yoy": nz(r_.yoy), "dup": nz(r_.dup), "incomplete": inc})
    json.dump(jsonable(bio_rows), open(os.path.join(out_dir, "biometric.json"), "w"), separators=(",", ":"))
    nat_bio = ctx.M.groupby("month")[["bio_5_17", "bio_17p"]].sum(min_count=1).reindex(ctx.months); nat_bio_series = [{"month": m, "bio_5_17": nz(v.bio_5_17), "bio_17p": nz(v.bio_17p), "partial": m in PARTIAL_MONTHS} for m, v in nat_bio.iterrows()]
    # ---- demographic update intelligence (UIDAI demographic master; bands 5-17 and 17+)
    D517, D17, DRW, DDP = pv("demo_5_17"), pv("demo_17p"), pv("demo_rows"), pv("demo_dup_rows")
    DT = pd.DataFrame({"b517": D517[m12].sum(axis=1, min_count=1), "b17p": D17[m12].sum(axis=1, min_count=1)}); DT["total"] = DT[["b517", "b17p"]].sum(axis=1, min_count=1)
    DT["share"] = DT.total / ctx.T[m12].sum(axis=1, min_count=1); DT["p517"] = DT.b517 / popb * 1000; DT["p17p"] = DT.b17p / popb * 1000; DT["pct17p"] = pct_less(DT.p17p)
    cur = D517[y26].sum(axis=1, min_count=1) + D17[y26].sum(axis=1, min_count=1); old_ = D517[y25].sum(axis=1, min_count=1) + D17[y25].sum(axis=1, min_count=1); DT["yoy"] = ((cur / old_) - 1) * 100
    DT["dup"] = DDP[m12].sum(axis=1) / DRW[m12].sum(axis=1)
    demo_blocks = {}; demo_rows = []
    for dk in D.index:
        r_ = DT.loc[dk]; inc = bool(ctx.truncated.get(dk, False))
        demo_blocks[dk] = {"available": bool(pd.notna(r_.total)), "window_months": [m12[0], m12[-1]], "demo_5_17": nz(r_.b517), "demo_17_plus": nz(r_.b17p), "total": nz(r_.total), "share_of_all_updates": nz(r_.share),
                          "per_1000_estimated_population": {"age_5_17": nz(r_.p517), "age_17_plus": nz(r_.p17p)}, "percentile_17_plus_among_districts": nz(r_.pct17p), "yoy_same_months_pct": nz(r_.yoy), "yoy_months": [y26[0], y26[-1]] if y26 else None, "exact_duplicate_row_share": nz(r_.dup),
                          "incomplete_source": inc, "reading": ("The source sheet for this state is cut at Excel's row limit, so these are lower bounds and no rates are shown." if inc else "Demographic updates are name, address, date of birth, gender, mobile and similar changes, with exact duplicate rows removed. A high rate can reflect migration, marriage, document correction or campaigns; it is not a quality finding. Rates use the rural + census-town population estimate, so city districts are skipped.")}
        demo_rows.append({"key": dk, "state": D.loc[dk, "state"], "district": D.loc[dk, "district"], "d517": nz(r_.b517), "d17p": nz(r_.b17p), "total": nz(r_.total), "share": nz(r_.share), "p517": nz(r_.p517), "p17p": nz(r_.p17p), "pct17p": nz(r_.pct17p), "yoy": nz(r_.yoy), "dup": nz(r_.dup), "incomplete": inc})
    json.dump(jsonable(demo_rows), open(os.path.join(out_dir, "demographic.json"), "w"), separators=(",", ":"))
    nat_demo = ctx.M.groupby("month")[["demo_5_17", "demo_17p"]].sum(min_count=1).reindex(ctx.months); nat_demo_series = [{"month": m, "demo_5_17": nz(v.demo_5_17), "demo_17p": nz(v.demo_17p), "partial": m in PARTIAL_MONTHS} for m, v in nat_demo.iterrows()]
    # ---- migration (Census 2011 D-01 place of birth, D-02 last residence); context, not current migration
    MG = pd.read_csv(os.path.join(bd, "migration_district.csv")).set_index("district_key") if ex("migration_district.csv") else pd.DataFrame()
    mig_blocks, mig_rows = {}, []
    for dk in D.index:
        ok_ = len(MG) and dk in MG.index and pd.notna(MG.loc[dk, "pop_2011"])
        if not ok_:
            mig_blocks[dk] = {"available": False, "reason": "No 2011 census district could be matched to this district with enough certainty (new district, or its villages come from several 2011 districts)." if len(MG) else "Census migration tables not loaded (run scripts/fetch-census-migration.py and pipeline/build/build_migration.py)."}; continue
        m = MG.loc[dk]; rel = m.migration_reliability
        mig_blocks[dk] = {"available": True, "reference": "Census of India 2011 (D-01 place of birth, D-02 last residence and duration)", "reliability": rel,
                          "applies_to": "this district" if rel == "DIRECT" else "the larger 2011 district this one was part of (numbers describe the older, bigger area)",
                          "population_2011": nz(m.pop_2011), "born_in_place": nz(m.born_in_place), "born_elsewhere_district": nz(m.born_elsewhere_district), "born_other_districts_state": nz(m.born_other_districts_state), "born_other_states": nz(m.born_other_states), "born_outside_india": nz(m.born_outside_india),
                          "not_born_here_share": nz(m.not_born_here_share), "other_state_born_share": nz(m.other_state_born_share),
                          "migrants_total": nz(m.migrants_total), "migrants_within_state": nz(m.migrants_within_state), "migrants_other_states": nz(m.migrants_other_states), "recent_0_9_total": nz(m.recent_0_9_total), "recent_lt1_total": nz(m.recent_lt1_total),
                          "recent_migrants_per_1000": nz(m.recent_migrants_per_1000), "recent_other_state_share": nz(m.recent_other_state_share_of_recent),
                          "top_birth_states": json.loads(m.top_birth_states) if isinstance(m.top_birth_states, str) and m.top_birth_states else [], "top_recent_origin_states": json.loads(m.top_recent_origin_states) if isinstance(m.top_recent_origin_states, str) and m.top_recent_origin_states else [],
                          "reading": "Share of residents counted in 2011 who were born elsewhere, and who had moved in within the previous 9 years. It shows how mobile the area's population was in 2011, not current migration and not the cause of any recent change. Age at migration, reasons and current address changes are not in these tables."}
        mig_rows.append({"key": dk, "state": D.loc[dk, "state"], "district": D.loc[dk, "district"], "reliability": rel, "pop": nz(m.pop_2011), "not_born_here": nz(m.not_born_here_share), "other_state_born": nz(m.other_state_born_share), "recent_per_1000": nz(m.recent_migrants_per_1000), "recent_other_state": nz(m.recent_other_state_share_of_recent),
                         "top_origin": (json.loads(m.top_recent_origin_states)[0]["state"] if isinstance(m.top_recent_origin_states, str) and m.top_recent_origin_states else None)})
    json.dump(jsonable(mig_rows), open(os.path.join(out_dir, "migration.json"), "w"), separators=(",", ":"))
    # ---- socio-economic backwardness (SECC 2011-12 composite, our own) + NITI Aspirational flag
    SE = pd.read_csv(os.path.join(bd, "socioeconomic_district.csv")).set_index("district_key") if ex("socioeconomic_district.csv") else pd.DataFrame()
    SS = pd.read_csv(os.path.join(bd, "socioeconomic_subdistrict.csv")) if ex("socioeconomic_subdistrict.csv") else pd.DataFrame()
    SE_LAB = {"illiteracy": "No education", "landless": "Landless households", "manual_labour_income": "Manual labour as main income", "kutcha_walls": "Kutcha (non-solid) walls", "no_salaried_member": "No salaried member", "low_income": "Top earner under Rs 5,000/month"}
    se_blocks, se_rows = {}, []
    for dk in D.index:
        e = SE.loc[dk] if len(SE) and dk in SE.index else None
        asp = bool(e is not None and pd.notna(e.aspirational_serial))
        flag = {"aspirational": asp, "source": "NITI Aayog Aspirational Districts Programme (2018 list of 112), as reproduced on Wikipedia", "note": (e.aspirational_note if asp and isinstance(e.aspirational_note, str) else None)}
        if e is None or e.status != "ASSESSED":
            why = {"MOSTLY_URBAN_NOT_ASSESSED": "Mostly urban district: the SECC indicators used here cover rural households only.", "MIXED_NOT_USED": "This district's villages come from several 2011 districts, so no figures are shown.", "NO_DATA": "No SECC rural data for this district."}.get(None if e is None else e.status, "Socio-economic tables not loaded.")
            se_blocks[dk] = {"available": False, "reason": why, "aspirational": flag}; 
            if asp: se_rows.append({"key": dk, "state": D.loc[dk, "state"], "district": D.loc[dk, "district"], "index": None, "band": None, "aspirational": True, "reliability": None})
            continue
        subs = SS[(SS.cd == e.cd) & SS["index"].notna()].sort_values("index", ascending=False) if len(SS) else SS
        inds = [{"key": k, "label": SE_LAB[k], "share": nz(e[k]), "percentile": nz(e["pct_" + k])} for k in SE_LAB]
        se_blocks[dk] = {"available": True, "reference": "SECC 2011-12 rural households (SHRUG v2.2, Development Data Lab)", "reliability": e.reliability, "applies_to": "this district" if e.reliability == "DIRECT" else "the larger 2011 district this one was part of",
                         "rural_households": nz(e.rural_households), "index": nz(e["index"]), "band": e.band, "indicators": inds, "sc_st_share": nz(e.sc_st_share), "aspirational": flag,
                         "worst_subdistricts": [{"name": (r_.subdistrict if isinstance(r_.subdistrict, str) else "Sub-district " + str(r_.sd)), "index": nz(r_["index"]), "households": nz(r_.secc_hh)} for _, r_ in subs.head(8).iterrows()],
                         "subdistricts_scored": int(len(subs)),
                         "reading": "Our own composite: the average national percentile of six rural deprivation indicators (0-100, higher = more deprived), from 2011-12. It is not an official classification and not part of the DCRI. Village-level backwardness needs SECC village data, which is not loaded."}
        se_rows.append({"key": dk, "state": D.loc[dk, "state"], "district": D.loc[dk, "district"], "index": nz(e["index"]), "band": e.band, "aspirational": asp, "reliability": e.reliability, "households": nz(e.rural_households),
                        "weakest": max(SE_LAB, key=lambda k: e["pct_" + k] if pd.notna(e["pct_" + k]) else -1)})
    json.dump(jsonable(se_rows), open(os.path.join(out_dir, "socioeconomic.json"), "w"), separators=(",", ":"))
    # ---- scheme-related coverage, STATE level only (NFHS-4 and NFHS-5 via MoSPI); no district figures exist in this source
    SCH_MEAS = {"health_insurance": "Households with a member covered by a health insurance / financing scheme", "clean_cooking_fuel": "Households using clean cooking fuel", "electricity": "Population in households with electricity",
                "improved_sanitation": "Population using improved sanitation", "improved_drinking_water": "Population with improved drinking water", "birth_registration_u5": "Under-5 births registered with civil authority", "institutional_births": "Institutional births", "full_vaccination_12_23m": "Children 12-23 months fully vaccinated", "women_literate": "Women who are literate", "women_10yr_schooling": "Women with 10+ years of schooling", "female_ever_school_6plus": "Females 6+ who ever attended school"}
    NF_ALIAS = {"Andaman & N. Islands": "Andaman and Nicobar Islands", "Jammu & Kashmir": "Jammu and Kashmir", "Puduchery": "Puducherry", "Dadra & Nagar Haveli and Daman & Diu": "Dadra and Nagar Haveli and Daman and Diu"}
    sch_state = {}
    if ex("nfhs_state_scheme_context.csv"):
        NF = pd.read_csv(os.path.join(bd, "nfhs_state_scheme_context.csv")); NF["state"] = NF.state.replace(NF_ALIAS); NF["v"] = pd.to_numeric(NF.value, errors="coerce")
        NF = NF[NF.sector == "Rural + Urban (Combined)"]
        for stn, g in NF.groupby("state"):
            ms = []
            for m, lab in SCH_MEAS.items():
                gm = g[g.measure == m]; v5 = gm[gm.survey == "nfhs-5"].v; v4 = gm[gm.survey == "nfhs-4"].v
                a = nz(v5.iloc[0]) if len(v5) else None; b = nz(v4.iloc[0]) if len(v4) else None
                if a is None and b is None: continue
                ms.append({"key": m, "label": lab, "nfhs5": a, "nfhs4": b, "change": (round(a - b, 1) if a is not None and b is not None else None)})
            sch_state[stn] = ms
    sch_india = sch_state.get("All India", [])
    SCH_NOTE = "National Family Health Survey 2019-21 (NFHS-5) and 2015-16 (NFHS-4), published by MoSPI. State level only: no district figures. These are survey estimates of household coverage, not scheme beneficiary counts. Household coverage of a scheme is not the same as Aadhaar seeding or authentication."
    ND = pd.read_csv(os.path.join(bd, "nfhs_district.csv")).set_index("district_key") if ex("nfhs_district.csv") else pd.DataFrame()
    ND_REP = json.load(open(os.path.join(bd, "nfhs_district_report.json"))) if ex("nfhs_district_report.json") else {}
    changed = ND_REP.get("states_with_district_changes", {})
    SCH_DNOTE = "District fact sheets of NFHS-5 (2019-21) and NFHS-4 (2015-16) from IIPS, as digitised by SaiSiddhardhaKalla/NFHS on GitHub (secondary source), matched to this district by name. Survey estimates of household coverage, not scheme beneficiary counts and not Aadhaar seeding. Small districts have wide margins of error."
    sch_blocks, sch_drows = {}, []
    for dk in D.index:
        stn = D.loc[dk, "state"]; ms = sch_state.get(stn)
        dm = None
        if len(ND) and dk in ND.index:
            r_ = ND.loc[dk]
            dm = [{"key": m, "label": SCH_MEAS.get(m, m.replace("_", " ").capitalize()), "nfhs5": nz(r_.get(m + "_5")), "nfhs4": nz(r_.get(m + "_4")), "change": (round(float(r_[m + "_5"]) - float(r_[m + "_4"]), 1) if pd.notna(r_.get(m + "_5")) and pd.notna(r_.get(m + "_4")) else None)} for m in ["health_insurance", "clean_cooking_fuel", "electricity", "improved_sanitation", "improved_drinking_water", "birth_registration_u5", "institutional_births", "full_vaccination_12_23m", "women_literate", "women_10yr_schooling", "female_ever_school_6plus"]]
            sch_drows.append({"key": dk, "state": stn, "district": D.loc[dk, "district"], "match": r_.match_method, **{m["key"]: m["nfhs5"] for m in dm}, **{m["key"] + "_4": m["nfhs4"] for m in dm}})
        dblock = ({"available": True, "level": "DISTRICT", "match_method": r_.match_method, "nfhs_name": r_.nfhs_district, "reference": SCH_DNOTE, "measures": dm,
                   "boundary_note": ("This state's district list has changed since NFHS-5, so a district may cover a different area than the survey did." if stn in changed else None)} if dm else
                  {"available": False, "reason": "No NFHS-5 district fact sheet could be matched to this district with certainty (new or re-drawn district), so only state figures are shown." if len(ND) else "District scheme tables not loaded."})
        sch_blocks[dk] = ({"available": True, "level": "STATE", "state": stn, "reference": SCH_NOTE, "measures": ms, "india": sch_india, "district": dblock} if ms else {"available": False, "reason": "No NFHS state figures matched this state." if sch_state else "Scheme tables not loaded.", "district": dblock})
    json.dump(jsonable(sch_drows), open(os.path.join(out_dir, "schemes_district.json"), "w"), separators=(",", ":"))
    json.dump(jsonable([{"state": k, "measures": v} for k, v in sch_state.items() if k != "All India"] + [{"state": "India", "measures": sch_india}]), open(os.path.join(out_dir, "schemes.json"), "w"), separators=(",", ":"))
    # ---- financial inclusion and digital connectivity (Census 2011 HH-12), compared with state and India medians of districts
    CN = pd.read_csv(os.path.join(bd, "connectivity_district.csv")).set_index("district_key") if ex("connectivity_district.csv") else pd.DataFrame()
    CC = pd.read_csv(os.path.join(bd, "connectivity_census_district.csv")) if ex("connectivity_census_district.csv") else pd.DataFrame()
    CN_IND = [("bank_share", "Households with a bank account / banking service"), ("mobile_share", "Households with a mobile phone"), ("computer_share", "Households with a computer or laptop"), ("internet_computer_share", "Households with a computer with internet"), ("no_assets_share", "Households with none of the listed assets")]
    if len(CC): CC["st"] = CC.cd.str[:2]; cn_india = CC[[k for k, _ in CN_IND]].median(); cn_state = CC.groupby("st")[[k for k, _ in CN_IND]].median()
    conn_blocks = {}
    for dk in D.index:
        if len(CN) and dk in CN.index and pd.notna(CN.loc[dk, "bank_share"]):
            c_ = CN.loc[dk]; stc = str(c_.cd)[:2]
            conn_blocks[dk] = {"available": True, "reference": "Census of India 2011, Houselisting table HH-12 (banking services and household assets)", "reliability": c_.reliability, "census_district_name": c_["name"], "households_2011": nz(c_.households_2011),
                               "applies_to": "this district" if c_.reliability in ("DIRECT", "NAME_MATCH") else "the larger 2011 district this one was part of (numbers describe the older, bigger area)",
                               "indicators": [{"key": k, "label": lab, "value": nz(c_[k]), "rural_value": nz(c_.get("rural_" + k)), "percentile": nz(c_.get("pct_" + k)), "state_median": nz(cn_state.loc[stc, k]) if stc in cn_state.index else None, "india_median": nz(cn_india[k])} for k, lab in CN_IND],
                               "reading": "2011 household bank-account and asset ownership. Mobile phone and internet use are much higher today, so these figures compare districts with each other; they do not describe current connectivity."}
        else: conn_blocks[dk] = {"available": False, "reason": "No Census 2011 household-asset district could be matched with enough certainty (new district, or its villages come from several 2011 districts)." if len(CN) else "Connectivity tables not loaded."}
    # ---- weather: rainfall and hot-day temperature for the last 12 months against the same calendar month in earlier years
    wx_blocks = {}
    WX = pd.read_csv(PATHS["weather_csv"]) if os.path.exists(PATHS["weather_csv"]) else pd.DataFrame()
    if len(WX):
        for dk, g in WX.groupby("district_key"):
            g = g.set_index("month").sort_index(); rows_ = []
            for m in [m for m in ctx.complete[-12:]]:
                if m not in g.index: continue
                hist = g[(g.index.str[5:] == m[5:]) & (g.index < m)]
                pr, tm = g.loc[m, "precip_mm"], g.loc[m, "tmax_mean_c"]; hp, ht = hist.precip_mm.dropna(), hist.tmax_mean_c.dropna()
                rows_.append({"month": m, "precip_mm": nz(pr), "normal_precip_mm": nz(hp.mean()) if len(hp) >= 3 else None, "precip_vs_normal_pct": (nz((pr - hp.mean()) / hp.mean() * 100) if len(hp) >= 3 and hp.mean() > 0 and pd.notna(pr) else None),
                              "tmax_mean_c": nz(tm), "normal_tmax_c": nz(ht.mean()) if len(ht) >= 3 else None, "tmax_vs_normal_c": (nz(tm - ht.mean()) if len(ht) >= 3 and pd.notna(tm) else None), "years_in_normal": int(len(hp))})
            wx_blocks[dk] = {"available": True, "source": "Open-Meteo historical archive (ERA5 reanalysis), CC BY 4.0; a point near the district's median school, not an area average", "months": rows_,
                             "reading": "Reanalysis rainfall and mean daily maximum temperature for the month, against the average of the same calendar month in earlier years (2021 onwards). It shows what the weather was, not whether roads or centres were disrupted."}
    weather_loaded = bool(os.path.exists(PATHS["weather_csv"])); mbu_rows = []
    for dk in D.index:
        r = D.loc[dk]; p = parts[dk]; dc = p.pop("_dc"); tl = p.pop("_tl")
        cm_ = p["child_mbu"]; cm_["camp_decision"] = camp_decision(cm_, p["infrastructure"], None if pd.isna(r.centres) else float(r.centres))
        pop = lambda k: None if pd.isna(r[k]) else float(r[k])
        dossier = {"key": dk, "state": r.state, "district": r.district, "census_state_code": None if pd.isna(r.census_state_code) else str(int(r.census_state_code)).zfill(2), "centroid": None if pd.isna(r.centroid_lat) else {"lat": float(r.centroid_lat), "lon": float(r.centroid_lon), "basis": "median of school coordinates in the district (user-supplied file)"},
                   "headline": {"villages_mapped": pop("villages_total"), "census_2011_population_mapped": pop("census2011_population_mapped"), "estimated_2025_population": pop("estimated_2025_population"), "estimated_2025_age_0_6": (pop("estimated_2025_age_0_6") if (pop("estimated_2025_age_0_6") or 0) > 0 else pop("derived_2025_age_0_6")), "centres": pop("centres"), "pins_with_activity": pop("pins_with_activity"), "schools": pop("schools"), "school_students": pop("school_students"),
                                "population_note": "Census 2011 and 2025-estimate figures cover rural villages and 3,093 census towns only; statutory-town populations are not in the supplied data. 2025 values are estimates, not Census 2025 counts."},
                   "dcri": dc, "timeline": tl, "trend": steps["trend"]["per_district"][dk], "peer": {k: (None if pd.isna(v) else (round(float(v), 1) if isinstance(v, (int, float, np.floating)) else v)) for k, v in pat.loc[dk].items()}, "migration": steps["migration"]["per_district"][dk],
                   "enrolment": {"available": bool((ctx.EM.district_key == dk).any()) if len(ctx.EM) else False, "note": "UIDAI new-enrolment master, 2025-01 to 2026-10, exact duplicate rows removed; age bands 0-5, 5-17 and 18+. The last month is partial."}, "pincodes": pin_tables.get(dk), "centre_list": ({"total": int(len(cen_groups[dk])), "rows": [{"id": c.id, "name": c.operator, "village": c.village, "pin": c.pin, "type": c.type, "lat": None if pd.isna(c.lat) else float(c.lat), "lon": None if pd.isna(c.lon) else float(c.lon)} for c in cen_groups[dk].head(60).itertuples()]} if dk in cen_groups else {"total": 0, "rows": []}),
                   "secc": secc_block(SC, dk), "biometric": bio_blocks[dk], "demographic": demo_blocks[dk], "migration_census": mig_blocks[dk], "socioeconomic": se_blocks[dk], "scheme_context": sch_blocks[dk], "connectivity": conn_blocks[dk], "weather": wx_blocks.get(dk, {"available": False, "reason": "Weather has not been collected for this district (no coordinates, or the download is incomplete)"}), "population": enrol_blocks(ER, SC, r, dk)[0], "enrolment_review": enrol_blocks(ER, SC, r, dk)[1], **p, "recommendations": pol[dk],
                   "audit": {"pipeline_version": VERSION, "agents": ["data", "quality", "pattern", "trend", "anomaly", "migration", "infrastructure", "child_mbu", "prediction", "evidence", "policy"], "thresholds": THRESHOLDS, "activity_months_used": ctx.complete, "weather_data_loaded": weather_loaded}}
        json.dump(jsonable(dossier), open(os.path.join(out_dir, "districts", fname(dk)), "w"), separators=(",", ":"))
        _im = p["infrastructure"].get("metrics", {}) or {}; _hf = (dossier.get("population") or {}).get("holders_formula") or {}; _tl12 = [t for t in tl if not t.get("partial")][-12:]; _cd = cm_["camp_decision"]
        mbu_rows.append({"key": dk, "state": r.state, "district": r.district, "condition": _cd["code"], "demand_signal": _cd["demand_signal"], "access_gap": _cd["access_gap"], "children_0_6_est": dossier["headline"]["estimated_2025_age_0_6"],
                         "holders_est": _hf.get("estimated_holders"), "bio_5_17_2025": cm_.get("bio_updates_5_17_2025"), "bio_5_17_per_1000": cm_.get("proxy_bio_updates_5_17_per_1000_pop_2025"), "bio_percentile": cm_.get("proxy_percentile"), "yoy": cm_.get("yoy_same_months"),
                         "shortfall": bool(cm_.get("shortfall_flag")), "large_schools": _im.get("large_schools"), "far_schools": _im.get("large_schools_far_from_centre"), "far_students": _im.get("students_in_far_large_schools"), "far_share": _im.get("far_students_share"),
                         "centres": dossier["headline"]["centres"], "pins_with_centre_share": _im.get("pins_with_centre_share"), "camp_candidates": len(cm_.get("camp_candidates") or []), "top_school": (cm_.get("camp_candidates") or [{}])[0].get("school"),
                         "last12_bio_5_17": sum(t.get("bio_5_17") or 0 for t in _tl12) if _tl12 else None, "truncated": bool(ctx.truncated.loc[dk])})
        recent = [a for a in p["anomalies"] if a.get("investigated")]; idx.append({"key": dk, "file": fname(dk), "state": r.state, "district": r.district, "dcri": dc["score"], "tier": dc["tier"], "rank": dc["rank"], "rank_in_state": dc["rank_in_state"], "status": dc["status"], "components": dc["components"], "components_available": dc["components_available"], "drivers": dc["drivers"], "data_confidence": dc["data_confidence"],
                    "population_2025_est": pop("estimated_2025_population"), "centres": pop("centres"), "anomalies_investigated": len(recent), "anomalies_unexplained": sum(1 for a in recent if a["outcome"] == "UNEXPLAINED_MANUAL_REVIEW"), "forecast_decline_risk": bool(p["forecast"].get("decline_risk")), "quality_codes": [f["code"] for f in p["quality_flags"]], "lat": None if pd.isna(r.centroid_lat) else round(float(r.centroid_lat), 3), "lon": None if pd.isna(r.centroid_lon) else round(float(r.centroid_lon), 3), "top_action": pol[dk][0]["code"] if pol[dk] else None, "pins_high_priority": pin_counts.get(dk, {}).get("high_priority", 0), "pins_review": pin_counts.get(dk, {}).get("review", 0), "pins_total": pin_counts.get(dk, {}).get("pins_total", 0), "secc_reliability": (SC.secc_reliability.get(dk) if len(SC) else None), "holders_formula": nz(ER.formula_holders.get(dk)) if len(ER) else None, "bio_per_1000_5_17": nz(BT.loc[dk, "p517"]), "bio_yoy": nz(BT.loc[dk, "yoy"]), "enrol_review": (ER.review_level.get(dk) if len(ER) else None), "enrol_per_1000": nz(ER.total_per_1000_pop.get(dk)) if len(ER) else None})
    json.dump(jsonable(mbu_rows), open(os.path.join(out_dir, "mbu.json"), "w"), separators=(",", ":"))
    idx.sort(key=lambda x: (x["rank"] is None, x["rank"] or 0, x["state"], x["district"]))
    v8 = pd.read_csv(os.path.join(build_dir or PATHS["build"], "v8_district_map.csv")); v8map = {f"{a}|{b}": c for a, b, c in zip(v8.state_code, v8.district, v8.dk)}
    tiers = pd.Series([i["tier"] for i in idx if i["tier"]]).value_counts().to_dict(); ds = data_agent.run(ctx); ev = steps["evidence"]["per_district"]
    national = {"version": VERSION, "built_utc": datetime.datetime.utcnow().isoformat(timespec="seconds") + "Z", "districts": len(idx), "ranked": int(sum(1 for i in idx if i["status"] == "RANKED")), "tiers": tiers, "weights": DCRI_WEIGHTS, "thresholds": THRESHOLDS, "ingestion": ds, "quality": {k: v for k, v in steps["quality"].items() if k != "per_district"},
                "trend": steps["trend"]["national"], "anomaly_rule": steps["anomaly"]["national"], "pattern": steps["pattern"]["national"], "prediction": steps["prediction"]["national"], "future_months": steps["prediction"]["future_months"], "months": ctx.months, "partial_months": sorted(PARTIAL_MONTHS), "truncated_states": sorted(TRUNCATED_STATES),
                "anomaly_counts": {"candidates": int(sum(len(v) for v in steps["anomaly"]["per_district"].values())), "investigated": int(sum(1 for v in ev.values() for a in v if a.get("investigated"))), "explained": int(sum(1 for v in ev.values() for a in v if a.get("outcome") == "EXPLAINED_BY_EVIDENCE")), "unexplained": int(sum(1 for v in ev.values() for a in v if a.get("outcome") == "UNEXPLAINED_MANUAL_REVIEW"))},
                "weather_loaded": weather_loaded, "biometric_national": nat_bio_series, "demographic_national": nat_demo_series, "extras": XR, "enrolment_review_report": (json.load(open(os.path.join(bd, "enrolment_review_report.json"))) if ex("enrolment_review_report.json") else None), "pin_status_reference": {"month": last_m, "baseline_months": prev3, "national_change_pct": round(nat_chg, 1)}, "enrolment_national": ([{"month": m, **{k: float(v) for k, v in r.items()}} for m, r in pd.read_csv(os.path.join(bd, "enrolment_national_monthly.csv")).set_index("month").iterrows()] if ex("enrolment_national_monthly.csv") else [])}
    json.dump(jsonable(idx), open(os.path.join(out_dir, "index.json"), "w"), separators=(",", ":")); json.dump(jsonable(national), open(os.path.join(out_dir, "national.json"), "w"), indent=1); json.dump(v8map, open(os.path.join(out_dir, "v8_district_map.json"), "w"), separators=(",", ":"))
    # ---- aggregate files for the national pages (Anomaly Investigation, Demand Forecast, Recommendations, Pincode Intelligence, Audit)
    an_rows = []; rec_rows = []; fc_rows = []; flag_rows = []
    for i in idx:
        d = json.load(open(os.path.join(out_dir, "districts", i["file"])))
        for a in d["anomalies"]:
            if a.get("investigated"): an_rows.append({"key": i["key"], "state": i["state"], "district": i["district"], "month": a["month"], "value": a["value"], "trailing_mean": a["trailing_mean"], "change_pct": a["change_pct"], "national_change_pct": a["national_change_pct"], "robust_z": a["robust_z"], "severity": a["severity"], "outcome": a["outcome"], "best": (a.get("best_explanation") or {}).get("name"), "best_confidence": (a.get("best_explanation") or {}).get("confidence"), "verdicts": {h["id"]: h["verdict"] for h in a["hypotheses"]}})
        for r in d["recommendations"]: rec_rows.append({"key": i["key"], "state": i["state"], "district": i["district"], "code": r["code"], "title": r["title"], "priority": r["priority"], "evidence_strength": r["evidence_strength"], "tier": i["tier"]})
        f = d.get("forecast") or {}
        if f.get("available"): fc_rows.append({"key": i["key"], "state": i["state"], "district": i["district"], "change_pct": f["mean_change_vs_trailing_3m_pct"], "max_p_drop_25pct": f["max_p_drop_25pct"], "decline_risk": f["decline_risk"], "next_month": f["forecast"][0]["forecast"] if f["forecast"] else None, "method": f["method"], "tier": i["tier"]})
        if d.get("pincodes"):
            for r in d["pincodes"]["rows"]:
                if r["status"] in ("HIGH_PRIORITY", "REVIEW"): flag_rows.append({"pin": r["pin"], "key": i["key"], "state": i["state"], "district": i["district"], "change_pct": r["change_pct"], "last": r["last"], "baseline": r["trailing_3m_mean"], "centres": r["centres"], "status": r["status"]})
    er_rows = []
    if len(ER):
        for dk, e in ER.iterrows():
            if e.review_level in ("REVIEW", "WATCH"): er_rows.append({"key": dk, "state": e.state, "district": D.loc[dk, "district"], "level": e.review_level, "flags": [f for f in str(e["flags"]).split(";") if f and f != "nan"], "enrol_total": nz(e.enrol_total), "per_1000": nz(e.total_per_1000_pop), "adult_per_1000": nz(e.adult_18p_per_1000_pop), "child_per_1000": nz(e.child_0_5_per_1000_age0_6), "adult_vs_median": nz(e.adult_18p_per_1000_pop_vs_median), "top3_pin_share": nz(e.top3_pin_share), "peak_month": nz(e.peak_month), "peak_ratio": nz(e.peak_month_ratio), "dup_share": nz(e.exact_duplicate_row_share), "state_penetration_pct": nz(e.state_penetration_pct), "saturation_context": e.adult_flag_saturation_context})
    json.dump(jsonable(er_rows), open(os.path.join(out_dir, "enrolment_review.json"), "w"), separators=(",", ":"))
    an_rows.sort(key=lambda x: (x["outcome"] != "UNEXPLAINED_MANUAL_REVIEW", x["change_pct"]))
    for nm_, rows_ in {"anomalies": an_rows, "recommendations": rec_rows, "forecasts": fc_rows, "pin_flags": flag_rows}.items(): json.dump(jsonable(rows_), open(os.path.join(out_dir, nm_ + ".json"), "w"), separators=(",", ":"))
    import shutil; shutil.copy(os.path.join(bd, "build_report.json"), os.path.join(out_dir, "build_report.json"))
    if len(PM): json.dump({p_: k_ for p_, k_ in pd.read_csv(os.path.join(bd, "pin_district.csv"), dtype=str)[["pin", "district_key"]].values}, open(os.path.join(out_dir, "pin_index.json"), "w"), separators=(",", ":"))
    return {"index": idx, "national": national, "steps": steps, "C": C, "score": score, "ctx": ctx}
