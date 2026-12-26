"""Agent 11 - Policy Recommendation Agent. Turns findings into suggested actions with their evidence and limits.
Every action is a suggestion: decisions are always made by people (decision = HUMAN_DECISION_REQUIRED). No cause is asserted unless evidence supports it."""
import os
import numpy as np, pandas as pd
from config import PATHS
def rec(rid, code, prio, title, action, why, evidence, strength, missing, hypothesis=False):
    return {"id": rid, "code": code, "priority": prio, "title": title, "recommended_action": action, "why_it_may_help": why, "evidence": evidence, "evidence_strength": strength, "missing_information": missing, "is_hypothesis": hypothesis, "decision": "HUMAN_DECISION_REQUIRED"}
def run(ctx, dossier_parts):
    out = {}
    for dk, p in dossier_parts.items():
        R = []; q = {f["code"] for f in p["quality_flags"]}; inf = p["infrastructure"]["metrics"]; ch = p["child_mbu"]; fc = p["forecast"]; an = [a for a in p["anomalies"] if a.get("investigated")]
        if "SOURCE_TRUNCATED" in q: R.append(rec(f"{dk}-data", "OBTAIN_COMPLETE_DATA", 1, "Obtain complete update records before judging this district", "Request the full biometric and demographic update records for this state as CSV files (the supplied workbooks stop at Excel's row limit), then re-run the pipeline.", "Totals are lower bounds, so low-looking activity may be missing rows and risk results are not ranked.", ["Both update workbooks stop at 1,048,575 rows for this state"], "HIGH", ["Complete update records for the state"]))
        if inf.get("pins_without_centre") is not None and p["infrastructure"]["centre_coverage_thin"]:
            R.append(rec(f"{dk}-access", "REVIEW_CENTRE_COVERAGE", 2, "Review service-centre coverage in active PINs without a listed centre", f"Check whether residents of the {int(inf['pins_without_centre'])} active PINs with no listed centre can reach a centre in a neighbouring PIN; consider a mobile or camp-based option where they cannot.", "Distance to the nearest centre is a common barrier; a short field check shows where a camp or new centre would matter most.",
                [f"{int(inf['centre_pins'])} of {int(inf['pins_with_activity'])} active PINs have a listed centre ({100*inf['pins_with_centre_share']:.0f}%)", f"centre-coverage percentile {inf['centre_share_percentile']:.0f} among districts"], "MODERATE", ["Centre operating status and hours", "Travel distance and transport links", "Confirmation the centre list is complete"], True))
        if ch["camp_candidates"] and (ch["shortfall_flag"] or ((ch["students_in_far_large_schools"] or 0) > 0 and p["infrastructure"]["centre_coverage_thin"])):
            top = ch["camp_candidates"][:5]
            R.append(rec(f"{dk}-mbu", "PLAN_SCHOOL_BASED_MBU_CAMPS", 3, "Consider school-based child biometric update camps", "Use the listed large schools that are far from any centre as candidates for school-based update camps; confirm school calendars and device availability first.", "Reaching children where they already gather avoids travel for families and targets the largest groups.",
                [f"{x['school']} - {x['students']} students, {x['km_to_nearest_centre']:.1f} km from the nearest centre" for x in top] + ([f"child biometric-update proxy at the {ch['proxy_percentile']:.0f}th percentile"] if ch["proxy_percentile"] is not None else []), "LOW", ["MBU-specific counts and single-year child ages", "School calendars and consent arrangements"], True))
        if p["infrastructure"]["network_weak"]:
            R.append(rec(f"{dk}-net", "AUDIT_CENTRE_CONNECTIVITY", 4, "Audit connectivity at centres (hypothesis)", "Check connectivity and uptime at the district's centres; compare with the speed tests before proposing any network intervention.", "Observed speed tests are weak here; an audit shows whether network limits service delivery before money is spent.",
                [f"download {inf['network_download_mbps']:.1f} Mbps, {100*inf['network_share_tiles_below_10mbps']:.0f}% of tiles below 10 Mbps", f"download percentile {inf['network_download_percentile']:.0f}"], "MODERATE", ["Whether the speed-test file is fixed or mobile data", "Centre-level connectivity and downtime records", "Evidence linking network quality to update activity"], True))
        for a in an:
            be = a.get("best_explanation") or {}
            if be.get("id") == "REMAP":
                det = next((i["detail"] for h in a["hypotheses"] if h["id"] == "REMAP" for i in h["items"]), "")
                R.append(rec(f"{dk}-remap-{a['month']}", "CONFIRM_PIN_REMAPPING", 2, f"Confirm the PIN-to-district change behind the {a['month']} drop", f"Ask the state UIDAI office whether PINs were moved between districts in {a['month']} (district reorganisation or re-mapping). Until confirmed, read this district together with the districts its PINs moved to, and do not treat the fall as lost access.", "Most of the fall reappears under the same PINs in other districts, so the change is in how records are filed, not in how many people are served.",
                    [det, f"updates {a['change_pct']:+.0f}% vs the trailing 3-month mean; national {a['national_change_pct']:+.0f}%"], "HIGH", ["Official PIN-to-district mapping and the date it changed"]))
            if a["outcome"] == "UNEXPLAINED_MANUAL_REVIEW":
                R.append(rec(f"{dk}-anom-{a['month']}", "MANUAL_REVIEW_OF_UNEXPLAINED_DROP", 5, f"Review the unexplained drop in {a['month']}", f"Ask the regional office what happened in {a['month']} (closures, camps, system changes) and record the answer.", "No hypothesis reached the minimum confidence with the evidence available, so a person must supply the missing context.",
                    [f"updates {a['change_pct']:+.0f}% vs the trailing 3-month mean; national {a['national_change_pct']:+.0f}%", f"robust z-score {a['robust_z']:.1f}"], "HIGH", ["Weather, scheme calendar and centre downtime data"]))
        if fc.get("available") and fc.get("decline_risk"):
            R.append(rec(f"{dk}-watch", "WATCHLIST_FORECAST_DECLINE", 6, "Add to the watchlist: update activity is forecast to fall", f"Monitor monthly: the model projects about {fc['mean_change_vs_trailing_3m_pct']:.0f}% lower activity than the last three months.", "Early attention lets teams check capacity before a shortfall shows up in the data.", [f"mean forecast change {fc['mean_change_vs_trailing_3m_pct']:+.0f}% over the next three months", f"highest probability of a 25%+ fall: {100*fc['max_p_drop_25pct']:.0f}%"], "MODERATE", ["Reasons for the projected decline (weather, schemes, capacity)"], True))
        miss = (["Weather data (Open-Meteo)"] if not os.path.exists(PATHS["weather_csv"]) else []) + ["Scheme / DBT rollout calendar", "Authentication and e-KYC volumes", "NITI Aayog SDG index", "RBI banking access", "MBU counts and single-year child ages"]
        R.append(rec(f"{dk}-data-requests", "DATA_REQUESTS", 7, "Data that would sharpen this district's diagnosis", "Load the pending datasets and re-run the pipeline.", "Each missing dataset leaves some hypotheses untestable for this district.", [], "HIGH", miss))
        R.sort(key=lambda r: (r["priority"], r["id"])); out[dk] = R
    return {"per_district": out}
