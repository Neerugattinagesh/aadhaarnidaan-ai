"""Agent 9 - Prediction Agent: forecasts next-3-month update activity per district; models are validated with a rolling-origin backtest and
used ONLY if they beat the naive baseline. Prediction intervals come from backtest residuals (empirical), not from assumed distributions."""
import numpy as np, pandas as pd, warnings
from sklearn.linear_model import Ridge
from sklearn.ensemble import RandomForestRegressor
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline
warnings.filterwarnings("ignore")
try: import lightgbm as lgb
except Exception: lgb = None
try: import xgboost as xgb
except Exception: xgb = None
def models():
    m = {"ridge": lambda: make_pipeline(StandardScaler(), Ridge(alpha=3.0)), "random_forest": lambda: RandomForestRegressor(n_estimators=150, min_samples_leaf=25, max_depth=8, n_jobs=-1, random_state=11)}
    if lgb: m["lightgbm"] = lambda: lgb.LGBMRegressor(n_estimators=150, learning_rate=0.05, num_leaves=15, min_child_samples=40, subsample=0.8, colsample_bytree=0.8, verbose=-1, random_state=11)
    if xgb: m["xgboost"] = lambda: xgb.XGBRegressor(n_estimators=150, max_depth=3, learning_rate=0.05, subsample=0.8, n_jobs=2, random_state=11, verbosity=0)
    return m
FEATS = ["r0", "r1", "r2", "slope3", "vol", "lvl", "nat0", "msin", "mcos"]
def features(T, N, t, month_of_target):
    """T: (D, n) levels; features at time index t for target t+1. Returns (DataFrame, trailing-3-month baseline)."""
    lg = lambda x: np.log(np.maximum(x, 1.0)); b = np.nanmean(T[:, t - 2:t + 1], axis=1); b3 = np.nanmean(T[:, t - 5:t - 2], axis=1)
    d = np.diff(lg(T[:, max(0, t - 6):t + 1]), axis=1); nb = np.nanmean(N[t - 2:t + 1])
    ang = 2 * np.pi * (month_of_target - 1) / 12
    return pd.DataFrame({"r0": lg(T[:, t]) - lg(b), "r1": lg(T[:, t - 1]) - lg(b), "r2": lg(T[:, t - 2]) - lg(b), "slope3": lg(b) - lg(b3), "vol": np.nanstd(d, axis=1), "lvl": lg(b), "nat0": np.log(max(N[t], 1) / max(nb, 1)),
                         "msin": np.sin(ang), "mcos": np.cos(ang)}), b
def run(ctx, horizon=3):
    c = ctx.complete; T = ctx.T[c].astype(float).values; N = np.nansum(T, axis=0); n = T.shape[1]; idx = ctx.T.index
    ok = (np.isfinite(T).sum(axis=1) >= 15) & ~ctx.truncated.values & (np.nanmin(np.where(np.isfinite(T), T, np.inf), axis=1) > 0)
    month_num = [int(m[5:]) for m in c]; rows = []; ys = []
    for t in range(5, n - 1):
        X, b = features(T[ok], N, t, month_num[t + 1]); y = np.log(np.maximum(T[ok][:, t + 1], 1)) - np.log(np.maximum(b, 1)); good = np.isfinite(X).all(axis=1) & np.isfinite(y)
        X = X[good].copy(); X["target_idx"] = t + 1; rows.append(X); ys.append(y[good])
    X = pd.concat(rows, ignore_index=True); y = np.concatenate(ys); tix = X.pop("target_idx").values
    folds = list(range(n - 6, n)); M = models(); res = {k: [] for k in M}; naive = []; preds_pool = {k: [] for k in M}; ytest_pool = []; fold_log = []
    for f in folds:
        tr, te = tix < f, tix == f
        if te.sum() == 0 or tr.sum() < 500: continue
        naive.append(float(np.mean(np.abs(y[te])))); ytest_pool.append(y[te])
        for k, mk in M.items():
            p = mk().fit(X.loc[tr, FEATS], y[tr]).predict(X.loc[te, FEATS]); res[k].append(float(np.mean(np.abs(p - y[te])))); preds_pool[k].append(p)
        fold_log.append({"target_month": c[f], "train_rows": int(tr.sum()), "test_rows": int(te.sum()), "naive_mae": naive[-1], **{f"{k}_mae": res[k][-1] for k in M}})
    mae = {k: float(np.mean(v)) for k, v in res.items()}; nmae = float(np.mean(naive)); skill = {k: 1 - mae[k] / nmae for k in mae}
    winners = [k for k, s in sorted(skill.items(), key=lambda kv: -kv[1]) if s > 0.03][:2]; yt = np.concatenate(ytest_pool)
    if winners: ens = np.mean([np.concatenate(preds_pool[k]) for k in winners], axis=0); resid = yt - ens; ens_mae = float(np.mean(np.abs(resid))); method = "ENSEMBLE(" + "+".join(winners) + ")"
    else: ens = np.zeros_like(yt); resid = yt; ens_mae = nmae; method = "NAIVE_BASELINE (no model beat the naive baseline by 3%)"
    q10, q90 = float(np.quantile(resid, 0.10)), float(np.quantile(resid, 0.90)); cover = float(np.mean((yt >= ens + np.quantile(resid, .1)) & (yt <= ens + np.quantile(resid, .9))))
    summary = {"method": method, "horizon_months": horizon, "backtest_folds": [c[f] for f in folds], "mae_log_by_model": mae, "naive_mae_log": nmae, "skill_vs_naive": skill, "selected_models": winners, "ensemble_mae_log": ens_mae,
               "ensemble_median_abs_pct_error": float(np.median(np.abs(np.exp(ens) / np.exp(yt) - 1))) if len(yt) else None, "interval_80pct_residual_quantiles": [q10, q90], "interval_empirical_coverage_in_backtest": cover, "training_rows": int(len(y)), "districts_modelled": int(ok.sum()), "fold_detail": fold_log,
               "reading": "Skill is measured on months the model never saw (April-September 2026). A model is used only if it beats the flat-baseline forecast by more than 3%; otherwise the forecast is the flat baseline with empirical intervals."}
    fitted = {k: M[k]().fit(X[FEATS], y) for k in winners}; Text = T[ok].copy(); Next = N.copy(); fut_months = []; y0, m0 = int(c[-1][:4]), int(c[-1][5:])
    out = {dk: [] for dk in idx}; base0 = np.nanmean(T[ok][:, n - 3:n], axis=1); pos = np.where(ok)[0]
    for h in range(1, horizon + 1):
        mm = m0 + h; yy = y0 + (mm - 1) // 12; mm = (mm - 1) % 12 + 1; label = f"{yy}-{mm:02d}"; fut_months.append(label); t = Text.shape[1] - 1
        Xf, b = features(Text, Next, t, mm); Xf = Xf.fillna(0)
        if h > 1: Xf["nat0"] = 0.0                                      # national movement unknown for future months: assume none
        mu = np.mean([fitted[k].predict(Xf[FEATS]) for k in winners], axis=0) if winners else np.zeros(len(b))
        nxt = np.maximum(b * np.exp(mu), 0); Text = np.c_[Text, nxt]; Next = np.r_[Next, Next[-3:].mean()]
        for i, p in enumerate(pos):
            sc = np.sqrt(h); lo = nxt[i] * np.exp(q10 * sc); hi = nxt[i] * np.exp(q90 * sc)
            out[idx[p]].append({"month": label, "forecast": float(nxt[i]), "lo80": float(lo), "hi80": float(hi), "change_vs_trailing_3m_pct": float((nxt[i] / base0[i] - 1) * 100)})
    for i, p in enumerate(pos):                                  # probability of a >=25% fall vs trailing mean, from backtest residuals
        for h, f in enumerate(out[idx[p]], start=1):
            logchg = np.log(max(f["forecast"], 1) / max(base0[i], 1)); f["p_drop_25pct"] = float(np.mean(logchg + resid * np.sqrt(h) <= np.log(0.75)))
    per = {}
    for dk in idx:
        fc = out[dk]
        if not fc: per[dk] = {"available": False, "reason": "source data truncated for this state" if ctx.truncated.loc[dk] else "fewer than 15 months of positive activity"}; continue
        mean_chg = float(np.mean([f["change_vs_trailing_3m_pct"] for f in fc])); per[dk] = {"available": True, "method": method, "forecast": fc, "mean_change_vs_trailing_3m_pct": mean_chg, "max_p_drop_25pct": float(max(f["p_drop_25pct"] for f in fc)), "decline_risk": bool(mean_chg <= -ctx.th["forecast_decline_pct"])}
    return {"per_district": per, "national": summary, "future_months": fut_months}
