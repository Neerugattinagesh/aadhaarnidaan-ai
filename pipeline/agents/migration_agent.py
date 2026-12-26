"""Agent 6 - Migration Investigation Agent: population-movement signal as ONE candidate hypothesis.
Only STATE-level Census 2011 D-13 data exist, so a district can never be confirmed as migration-driven from this data."""
import os, json
import numpy as np, pandas as pd
from config import PATHS
def run(ctx):
    D = ctx.D; st = D.groupby("state").agg(m=("migration_state_total_0_9yrs", "first"), s=("migration_state_share_15_29", "first"), o=("migration_state_top_origins", "first"))
    rk = st.m.rank(pct=True); out = {}
    f = os.path.join(PATHS["build"], "migration_district.csv"); MD = pd.read_csv(f).set_index("district_key") if os.path.exists(f) else pd.DataFrame()
    dpct = MD.recent_migrants_per_1000.rank(pct=True) * 100 if len(MD) else None
    for dk in D.index:
        s = D.loc[dk, "state"]; r = st.loc[s]
        out[dk] = {"level": "STATE_LEVEL_CONTEXT", "state_recent_migrants_0_9yrs": None if pd.isna(r.m) else float(r.m), "state_share_aged_15_29": None if pd.isna(r.s) else float(r.s), "state_top_origins": None if pd.isna(r.o) else r.o,
                   "state_migrant_volume_percentile": None if pd.isna(rk.get(s)) else round(float(rk[s]) * 100, 1), "district_level_available": False,
                   "district_2011": None,
                   "reading": "Census 2011 D-13 has no district rows, so this cannot show whether movement explains this district's pattern; it only places the state among others. District-level D-series or UIDAI address-change flows are needed."}
    for dk in D.index:
        if len(MD) and dk in MD.index and pd.notna(MD.loc[dk, "pop_2011"]):
            m = MD.loc[dk]; out[dk]["level"] = "DISTRICT_2011_CENSUS"; out[dk]["district_level_available"] = True
            out[dk]["district_2011"] = {"reliability": m.migration_reliability, "recent_migrants_per_1000": None if pd.isna(m.recent_migrants_per_1000) else float(m.recent_migrants_per_1000),
                                        "percentile": None if pd.isna(dpct.get(dk)) else round(float(dpct[dk]), 1), "not_born_here_share": None if pd.isna(m.not_born_here_share) else float(m.not_born_here_share)}
            out[dk]["reading"] = "Census 2011 district figures (D-01, D-02) are the latest district-level migration data available; they describe 2011 and, where the district was later split, the older larger district. They show how mobile the area's population was, not what happened in the anomaly month."
    return {"per_district": out}
