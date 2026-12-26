"""Agent 7 - Infrastructure Investigation Agent: service-capacity and connectivity evidence (centres, network tests, schools far from centres)."""
import numpy as np, pandas as pd
def run(ctx):
    D = ctx.D; th = ctx.th; o = pd.DataFrame(index=D.index)
    o["pins_with_activity"] = D.pins_with_activity; o["centre_pins"] = D.centre_pins.fillna(0); o["pins_with_centre_share"] = np.where(D.pins_with_activity > 0, (o.centre_pins / D.pins_with_activity).clip(upper=1), np.nan)
    o["pins_without_centre"] = np.where(D.pins_with_activity > 0, (D.pins_with_activity - o.centre_pins).clip(lower=0), np.nan)
    o["centres"] = D.centres.fillna(0); o["centres_per_100k_mapped_pop"] = np.where(ctx.eligible_rate, o.centres / D.estimated_2025_population * 1e5, np.nan)
    net_ok = D.ookla_tests >= th["network_min_tests"]; o["network_download_mbps"] = D.download_mbps.where(net_ok); o["network_share_tiles_below_10mbps"] = D.share_tiles_below_10mbps.where(net_ok)
    o["network_download_percentile"] = o.network_download_mbps.rank(pct=True) * 100
    o["centre_share_percentile"] = o.pins_with_centre_share.rank(pct=True) * 100; o["centres_per_100k_percentile"] = o.centres_per_100k_mapped_pop.rank(pct=True) * 100
    o["large_schools"] = D.large_schools; o["large_schools_far_from_centre"] = D.large_schools_far_from_centre; o["students_in_far_large_schools"] = D.students_in_far_large_schools
    o["far_students_share"] = np.where(D.school_students > 0, D.students_in_far_large_schools / D.school_students, np.nan)
    per = {}
    for dk in D.index:
        r = o.loc[dk]; ev = []
        if pd.notna(r.pins_with_centre_share): ev.append({"label": "Active PINs that have a listed centre", "value": f"{int(r.centre_pins)} of {int(r.pins_with_activity)} ({100*r.pins_with_centre_share:.0f}%)", "basis": "OBSERVED"})
        if pd.notna(r.network_download_mbps): ev.append({"label": "Test-weighted download speed", "value": f"{r.network_download_mbps:.1f} Mbps ({int(D.loc[dk,'ookla_tests'])} tests; {100*r.network_share_tiles_below_10mbps:.0f}% of tiles below 10 Mbps)", "basis": "OBSERVED"})
        per[dk] = {"metrics": {k: (None if pd.isna(v) else float(v)) for k, v in r.items()}, "evidence": ev, "network_weak": bool(pd.notna(r.network_download_percentile) and r.network_download_percentile <= th["network_low_percentile"]),
                   "centre_coverage_thin": bool(pd.notna(r.centre_share_percentile) and r.centre_share_percentile <= th["centre_low_percentile"]), "centre_data_note": "Centre operating status, hours and transaction logs are not in the supplied files."}
    return {"per_district": per, "table": o}
