"""Shared, read-only context handed to every agent."""
import os, json, calendar
import numpy as np, pandas as pd
from config import PATHS, PARTIAL_MONTHS, TRUNCATED_STATES, THRESHOLDS

def jsonable(o):
    if isinstance(o, dict): return {str(k): jsonable(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)): return [jsonable(v) for v in o]
    if isinstance(o, (np.integer,)): return int(o)
    if isinstance(o, (np.floating, float)): return None if (o is None or not np.isfinite(o)) else (int(o) if float(o).is_integer() and abs(o) < 1e15 else round(float(o), 4))
    if isinstance(o, (np.bool_,)): return bool(o)
    if isinstance(o, pd.Timestamp): return o.isoformat()
    return o

def days_in(month):
    y, m = int(month[:4]), int(month[5:]); return calendar.monthrange(y, m)[1]

class Context:
    def __init__(self, build_dir=None):
        b = build_dir or PATHS["build"]
        self.D = pd.read_csv(os.path.join(b, "districts_base.csv")).set_index("district_key", drop=False)
        self.M = pd.read_csv(os.path.join(b, "district_monthly.csv"))
        self.EM = pd.read_csv(os.path.join(b, "enrolment_monthly.csv")) if os.path.exists(os.path.join(b, "enrolment_monthly.csv")) else pd.DataFrame(columns=["district_key", "month"])
        self.camps = pd.read_csv(os.path.join(b, "school_camp_candidates.csv"), dtype={"pin": str}) if os.path.exists(os.path.join(b, "school_camp_candidates.csv")) else pd.DataFrame()
        self.build_report = json.load(open(os.path.join(b, "build_report.json")))
        self.months = sorted(self.M.month.unique()); self.complete = [m for m in self.months if m not in PARTIAL_MONTHS]
        piv = lambda col: self.M.pivot(index="district_key", columns="month", values=col).reindex(self.D.index).reindex(columns=self.months)
        self.T = piv("total_updates"); self.Tall = piv("total_updates_all_rows")
        self.BIO = (piv("bio_5_17").fillna(0) + piv("bio_17p").fillna(0)).where(self.T.notna()); self.DEMO = (piv("demo_5_17").fillna(0) + piv("demo_17p").fillna(0)).where(self.T.notna())
        self.BIO517 = piv("bio_5_17"); self.ROWS = piv("bio_rows").fillna(0) + piv("demo_rows").fillna(0); self.DUP = piv("bio_dup_rows").fillna(0) + piv("demo_dup_rows").fillna(0)
        self.DAYS = pd.concat([piv("bio_days"), piv("demo_days")]).groupby(level=0).min().reindex(self.D.index)
        self.N = self.T[self.complete].sum()                         # national monthly total (complete months)
        self.truncated = self.D.state.isin(TRUNCATED_STATES)
        self.eligible_rate = (self.D.activity_share_in_village_pins >= THRESHOLDS["urban_dominated_share"]) & self.D.estimated_2025_population.notna()
        self.th = THRESHOLDS

def pct_rank(series, higher_is_worse=True, mask=None):
    s = series.copy()
    if mask is not None: s = s.where(mask)
    r = s.rank(pct=True, method="average") * 100
    return r if higher_is_worse else (100 - r + 100 / max(s.notna().sum(), 1))
