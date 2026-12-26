#!/usr/bin/env python3
"""
Train and evaluate next-month update-demand models per pincode.

    pip install -r ml/requirements.txt
    python ml/train_risk.py                       # uses data/raw and public/data
    python ml/train_risk.py --target demographic  # or biometric (default) / total

What it does
  1. Builds a pincode x month table from the real 2025 CSVs (month index = calendar month).
  2. Makes features from PAST months only (lags, rolling means, seasonality) plus centre features.
  3. Splits by TIME (never randomly): train < validation < test months.
  4. Fits Random Forest, XGBoost, LightGBM and their average; compares with naive baselines.
  5. Reports MAE, RMSE, Spearman rank correlation, then SHAP importance for LightGBM.
  6. Saves models and a results JSON in ml/out/.

Safeguards
  - Files whose name says random/randomized/simulated are refused (override: --allow-simulated, for pipeline
    testing only). Scores on such files measure noise, not demand.
  - Months with no data at all (Jan, Feb; Aug for demographic) are NaN, not zero, and are never used as targets.
  - Results are printed with the number of training months, because one year cannot show real seasonality or trend.
"""
import argparse, json, re, sys
from pathlib import Path
import numpy as np
import pandas as pd
from scipy.stats import spearmanr
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_absolute_error, mean_squared_error

ap = argparse.ArgumentParser()
ap.add_argument('--bio', default='data/raw/aggregated_biometric.csv')
ap.add_argument('--demo', default='data/raw/aggregated_demographic.csv')
ap.add_argument('--centres', default='public/data/states')
ap.add_argument('--target', choices=['biometric', 'demographic', 'total'], default='biometric')
ap.add_argument('--val-month', type=int, default=10, help='validation target month (default Oct)')
ap.add_argument('--test-months', type=int, nargs='+', default=[11, 12])
ap.add_argument('--out', default='ml/out')
ap.add_argument('--allow-simulated', action='store_true')
args = ap.parse_args()

for f in (args.bio, args.demo):
    if re.search(r'random|simulat', Path(f).name, re.I) and not args.allow_simulated:
        sys.exit(f'Refusing {f}: the file name says it holds random/simulated values. Scores on it measure noise, not demand.\n'
                 'Use --allow-simulated only to check that the pipeline runs.')

# ---------- 1. pincode x month table ----------
def load(path, kind):
    d = pd.read_csv(path)
    a = [c for c in d.columns if c.endswith('_age_5_17')][0]
    b = [c for c in d.columns if c.endswith('_age_17_')][0]
    d[kind] = d[a] + d[b]
    return d.groupby(['pincode', 'month'])[kind].sum().unstack('month').reindex(columns=range(1, 13))

bio, demo = load(args.bio, 'biometric'), load(args.demo, 'demographic')
pins = bio.index.union(demo.index)
bio, demo = bio.reindex(pins), demo.reindex(pins)
# A month where a whole source is empty is missing, not zero.
for df in (bio, demo):
    for m in df.columns:
        if df[m].fillna(0).sum() == 0:
            df[m] = np.nan
bio, demo = bio.fillna(0).where(bio.notna().any(axis=1) | True), demo
empty_bio = [m for m in range(1, 13) if bio[m].sum() == 0]
empty_demo = [m for m in range(1, 13) if demo[m].sum() == 0]
# restore NaN for fully empty months
for m in empty_bio: bio[m] = np.nan
for m in empty_demo: demo[m] = np.nan
series = {'biometric': bio, 'demographic': demo, 'total': bio.add(demo, fill_value=np.nan)}
Y = series[args.target]
bad = [m for m in range(1, 13) if Y[m].isna().all()]

# ---------- centre features ----------
rows = []
for f in Path(args.centres).glob('*.json'):
    sd = json.loads(f.read_text(encoding='utf-8'))
    for c in sd['centres']:
        rows.append({'pincode': int(c['pin']), 'enrol': c['type'].startswith('Enrolment'), 'state': sd['code']})
cen = pd.DataFrame(rows)
cf = cen.groupby('pincode').agg(centres=('enrol', 'size'), enrol_centres=('enrol', 'sum'), state=('state', 'first'))
cf = cf.reindex(pins)
cf['centres'] = cf['centres'].fillna(0)
cf['enrol_centres'] = cf['enrol_centres'].fillna(0)
cf['state'] = cf['state'].astype('category').cat.codes  # unknown -> -1

# ---------- 2. features from the past only ----------
def make(target_month):
    """One row per pincode: predict month `target_month` from months before it."""
    X = pd.DataFrame(index=pins)
    for k in (1, 2, 3):
        m = target_month - k
        X[f'{args.target}_lag{k}'] = Y[m] if m >= 1 else np.nan
        X[f'bio_lag{k}'] = bio[m] if m >= 1 else np.nan
        X[f'demo_lag{k}'] = demo[m] if m >= 1 else np.nan
    lags = X[[f'{args.target}_lag{k}' for k in (1, 2, 3)]]
    X['roll_mean3'] = lags.mean(axis=1)
    X['roll_std3'] = lags.std(axis=1)
    X['slope3'] = (X[f'{args.target}_lag1'] - X[f'{args.target}_lag3']) / 2
    X['month'] = target_month
    X['month_sin'] = np.sin(2 * np.pi * target_month / 12)
    X['month_cos'] = np.cos(2 * np.pi * target_month / 12)
    X['centres'] = cf['centres']
    X['enrol_centres'] = cf['enrol_centres']
    X['state'] = cf['state']
    X['load_per_centre_lag1'] = X[f'{args.target}_lag1'] / X['centres'].replace(0, np.nan)
    X['target_month'] = target_month
    return X, Y[target_month]

usable = [m for m in range(1, 13) if m not in bad and sum(not Y[k].isna().all() for k in (m - 1, m - 2, m - 3) if k >= 1) >= 2]
train_m = [m for m in usable if m < args.val_month]
test_m = [m for m in args.test_months if m in usable]
if not train_m or args.val_month not in usable or not test_m:
    sys.exit(f'Not enough usable months. Months with target data: {usable}. Needs train < {args.val_month} < test.')

def stack(ms):
    parts = [make(m) for m in ms]
    X = pd.concat([p[0] for p in parts]); y = pd.concat([p[1] for p in parts])
    keep = y.notna()
    return X[keep.values], y[keep].values

Xtr, ytr = stack(train_m); Xva, yva = stack([args.val_month]); Xte, yte = stack(test_m)
feats = [c for c in Xtr.columns if c != 'target_month']
print(f'Target: {args.target}. Months with no data (never used): {bad}')
print(f'Train target months {train_m} ({len(Xtr):,} rows) | validation {args.val_month} ({len(Xva):,}) | test {test_m} ({len(Xte):,})')
print('NOTE: this is a short history; treat results as provisional, not as evidence of seasonality or trend.\n')

# ---------- 3. models ----------
import xgboost as xgb, lightgbm as lgb
ylog = np.log1p  # counts are heavy-tailed; fit in log space
rf = RandomForestRegressor(n_estimators=300, min_samples_leaf=5, n_jobs=-1, random_state=0)
xg = xgb.XGBRegressor(n_estimators=600, learning_rate=0.05, max_depth=6, subsample=0.8, colsample_bytree=0.8,
                      early_stopping_rounds=40, random_state=0, n_jobs=-1)
lg = lgb.LGBMRegressor(n_estimators=600, learning_rate=0.05, num_leaves=63, subsample=0.8, colsample_bytree=0.8, random_state=0, n_jobs=-1, verbose=-1)

rf.fit(Xtr[feats].fillna(-1), ylog(ytr))
xg.fit(Xtr[feats], ylog(ytr), eval_set=[(Xva[feats], ylog(yva))], verbose=False)
lg.fit(Xtr[feats], ylog(ytr), eval_set=[(Xva[feats], ylog(yva))], callbacks=[lgb.early_stopping(40, verbose=False)])

def predict(m, X):
    Z = X[feats].fillna(-1) if m is rf else X[feats]
    return np.expm1(m.predict(Z)).clip(min=0)

def score(y, p):
    return {'MAE': float(mean_absolute_error(y, p)), 'RMSE': float(np.sqrt(mean_squared_error(y, p))),
            'Spearman': float(spearmanr(y, p).statistic)}

results = {}
base_last = Xte[f'{args.target}_lag1'].fillna(0).values
base_mean = Xte['roll_mean3'].fillna(0).values
results['naive_last_month'] = score(yte, base_last)
results['naive_mean_last3'] = score(yte, base_mean)
preds = {n: predict(m, Xte) for n, m in [('random_forest', rf), ('xgboost', xg), ('lightgbm', lg)]}
for n, p in preds.items(): results[n] = score(yte, p)
results['ensemble_mean'] = score(yte, np.mean(list(preds.values()), axis=0))

# ---------- 4. report ----------
tab = pd.DataFrame(results).T
tab['MAE vs naive-last'] = tab['MAE'] / tab.loc['naive_last_month', 'MAE']
print(tab.round(3).to_string())
best = tab.drop(index=['naive_last_month', 'naive_mean_last3'])['MAE'].idxmin()
beats = tab.loc[best, 'MAE'] < min(tab.loc['naive_last_month', 'MAE'], tab.loc['naive_mean_last3', 'MAE'])
print(f"\nBest model by MAE: {best}. Beats both naive baselines: {'yes' if beats else 'NO - do not use for decisions'}")

# ---------- 5. SHAP (LightGBM) ----------
import shap
sample = Xte[feats].sample(min(5000, len(Xte)), random_state=0)
sv = shap.TreeExplainer(lg).shap_values(sample)
imp = pd.Series(np.abs(sv).mean(axis=0), index=feats).sort_values(ascending=False)
print('\nTop SHAP features (mean |value|, log scale):'); print(imp.head(8).round(4).to_string())

# ---------- 6. save ----------
out = Path(args.out); out.mkdir(parents=True, exist_ok=True)
import joblib
for n, m in [('random_forest', rf), ('xgboost', xg), ('lightgbm', lg)]: joblib.dump(m, out / f'{n}.joblib')
(out / 'results.json').write_text(json.dumps({
    'target': args.target, 'train_months': train_m, 'val_month': args.val_month, 'test_months': test_m,
    'empty_months': bad, 'metrics': results, 'shap_top': imp.head(15).round(5).to_dict(), 'features': feats,
    'warning': 'Short history. Provisional. Associative, not causal.'}, indent=1))
print(f'\nSaved models and results to {out}/')
