"""Agent 3 - Pattern Agent: regional and cross-indicator patterns (peer groups, percentile ranks, Kruskal-Wallis across states)."""
import numpy as np, pandas as pd
from scipy import stats
from sklearn.cluster import KMeans
from sklearn.preprocessing import StandardScaler
from .context import pct_rank
def run(ctx):
    D = ctx.D; act25 = ctx.T[[m for m in ctx.complete if m.startswith("2025")]].sum(axis=1, min_count=6)
    out = pd.DataFrame(index=D.index); out["updates_2025"] = act25
    out["updates_per_1000_pop_2025"] = np.where(ctx.eligible_rate, act25 / D.estimated_2025_population * 1000, np.nan)
    out["pins_with_centre_share"] = np.where(D.pins_with_activity > 0, (D.centre_pins.fillna(0) / D.pins_with_activity).clip(upper=1), np.nan)
    ok = ~ctx.truncated; res = {}
    out["pct_national_activity_per_1000"] = pct_rank(out.updates_per_1000_pop_2025, mask=ok)
    st = D.state; out["pct_in_state_activity_per_1000"] = out.groupby(st).updates_per_1000_pop_2025.rank(pct=True) * 100
    feats = pd.DataFrame({"log_act": np.log1p(out.updates_per_1000_pop_2025), "centre_share": out.pins_with_centre_share, "net_low": D.share_tiles_below_10mbps, "village_pin_share": D.activity_share_in_village_pins, "log_pop": np.log1p(D.estimated_2025_population)})
    use = feats.dropna(thresh=4).index.intersection(D.index[ok]); X = feats.loc[use].fillna(feats.loc[use].median()); Z = StandardScaler().fit_transform(X)
    km = KMeans(n_clusters=5, n_init=10, random_state=7).fit(Z); lab = pd.Series(km.labels_, index=use); prof = X.groupby(lab).median()
    names = {}
    for c in prof.index:
        r = prof.loc[c]; tags = []
        tags.append("higher activity" if r.log_act >= prof.log_act.median() else "lower activity"); tags.append("better centre coverage" if r.centre_share >= prof.centre_share.median() else "thinner centre coverage"); tags.append("weaker network" if r.net_low >= prof.net_low.median() else "stronger network")
        names[int(c)] = " / ".join(tags)
    out["peer_group"] = lab.map(lambda c: int(c)); out["peer_group_label"] = lab.map(lambda c: names[int(c)])
    ds = out.dropna(subset=["updates_per_1000_pop_2025"]).loc[lambda x: ~ctx.truncated.reindex(x.index)]; groups = [g.updates_per_1000_pop_2025.values for s, g in ds.groupby(st.reindex(ds.index)) if len(g) >= 5]
    kw = stats.kruskal(*groups) if len(groups) >= 3 else None
    res["kruskal_wallis_states"] = {"statistic": round(float(kw.statistic), 2), "p_value": float(kw.pvalue), "states_tested": len(groups), "districts": int(sum(len(g) for g in groups)), "reading": "Update intensity per 1,000 mapped population differs significantly between states" if kw.pvalue < 0.05 else "No significant difference between states"} if kw else None
    res["peer_groups"] = {int(c): {"label": names[int(c)], "districts": int((lab == c).sum()), "median_activity_per_1000": round(float(np.expm1(prof.loc[c, "log_act"])), 1), "median_pins_with_centre_share": round(float(prof.loc[c, "centre_share"]), 3)} for c in prof.index}
    return {"per_district": out, "national": res}
