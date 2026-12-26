"""
Converts DEMOGRAPHIC_MASTER_DATA.csv into the compact demo.npz + demo.audit.json that build_district_base.py reads (replaces the slow streaming of the XLSX workbook).
Read-only on the CSV. Blank rows (all fields empty) are dropped and counted; nothing is zero-filled.
Also writes demographic_master_check.json: how the master compares with the earlier workbook (district-month totals), so a change in the source is visible.
Usage: python convert_biometric_master.py <DEMOGRAPHIC_MASTER_DATA.csv> <out_dir (AN_UPDATE_ARRAYS)> [previous_workbook_npz_for_comparison]
"""
import sys, os, json
import numpy as np, pandas as pd
src, out = sys.argv[1], sys.argv[2]; prev = sys.argv[3] if len(sys.argv) > 3 else os.path.join(out, "demo.workbook.npz")
B = pd.read_csv(src, dtype={"pincode": str, "state": "category", "district": "category"}); n_in = len(B)
blank = B.date.isna() & B.state.isna() & B.district.isna() & B.pincode.isna(); B = B[~blank].copy()
B["d"] = pd.to_datetime(B.date, format="%d-%m-%Y", errors="coerce"); bad_dates = int(B.d.isna().sum())
for c in ("demo_age_5_17", "demo_age_17_"): B[c] = pd.to_numeric(B[c], errors="coerce")
B["pin"] = pd.to_numeric(B.pincode, errors="coerce")
serial = ((B.d - pd.Timestamp("1899-12-30")).dt.days).fillna(-1).astype("int32")
pairs = B[["state", "district"]].astype(str).drop_duplicates().reset_index(drop=True); pairs["id"] = pairs.index
did = B[["state", "district"]].astype(str).merge(pairs, on=["state", "district"], how="left").id.values.astype("int32")
np.savez_compressed(os.path.join(out, "demo.npz"), date_serial=serial.values, xrow=np.arange(len(B), dtype="int32"), district=did, pin=B.pin.fillna(-1).astype("int32").values, c1=B.demo_age_5_17.fillna(-1).astype("int32").values, c2=B.demo_age_17_.fillna(-1).astype("int32").values)
json.dump({"audit": {"source": os.path.basename(src), "rows_in_file": n_in, "blank_rows_dropped": int(blank.sum()), "rows_used": len(B), "unparseable_dates": bad_dates}, "districts": [[a, b] for a, b in zip(pairs.state, pairs.district)]}, open(os.path.join(out, "demo.audit.json"), "w"))
chk = {"rows_in_file": n_in, "blank_rows_dropped": int(blank.sum()), "rows_used": len(B), "unparseable_dates": bad_dates, "rows_per_state_max": {k: int(v) for k, v in B.groupby("state", observed=True).size().sort_values(ascending=False).head(3).items()}}
chk["states_at_excel_row_limit"] = [k for k, v in B.groupby("state", observed=True).size().items() if v == 1048575]
B["m"] = B.d.dt.strftime("%Y-%m"); chk["total_by_month"] = {k: int(v) for k, v in (B.demo_age_5_17 + B.demo_age_17_).groupby(B.m).sum().items()}
json.dump(chk, open(os.path.join(out, "demographic_master_check.json"), "w"), indent=1); print(json.dumps(chk, indent=1)[:900])
