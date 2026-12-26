"""Replace one state's biometric and demographic update figures with complete CSV exports, then mark the state complete.

Used when the original Excel workbooks stopped at 1,048,575 rows for a state (Tamil Nadu, Uttar Pradesh).
Inputs are the UIDAI daily exports (data.gov.in):
  biometric:   date, state, district, pincode, bio_age_5_17, bio_age_17_
  demographic: date, state, district, pincode, demo_age_5_17, demo_age_17_
Same rules as build_district_base.py / build_district_extras.py: exact duplicate rows are dropped from the de-duplicated
counts (and counted), PINs must have 6 digits, and records after the project's last day (16 Oct 2026, the partial month)
are left out so every state covers the same period.

Updates pipeline/build/: district_monthly.csv, pin_monthly.csv, pin_district.csv (PINs of this state), districts_base.csv
(state_truncated), build_report.json (a note). Then edits pipeline/config.py to take the state off TRUNCATED_STATES.
Afterwards run:  python pipeline/run_all.py
A .bak copy is kept of every file the first time it is changed.

Usage: python pipeline/build/replace_state_updates.py BIO.csv DEMO.csv "Tamil Nadu" [--dry-run]
"""
import json, os, re, shutil, sys
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__)); PROJECT = os.path.normpath(os.path.join(HERE, "..", ".."))
B = os.path.join(PROJECT, "pipeline", "build")
sys.path.insert(0, os.path.join(PROJECT, "pipeline")); from config import PARTIAL_MONTHS, TRUNCATED_STATES
args = [a for a in sys.argv[1:] if not a.startswith("--")]; DRY = "--dry-run" in sys.argv
if len(args) < 3: sys.exit(__doc__)
BIO, DEMO, STATE = args
LAST_DAY = os.environ.get("AN_LAST_DAY", "2026-10-16")
def slug(s): return re.sub(r"[^a-z0-9]+", "-", re.sub(r"\b(the)\b", " ", str(s).lower().replace("&", " and "))).strip("-")
def backup(p):
    if not DRY and not os.path.exists(p + ".bak"): shutil.copy(p, p + ".bak")

base = pd.read_csv(os.path.join(B, "districts_base.csv"))
keys = {k.split("|")[1]: k for k in base[base.state == STATE].district_key}
if not keys: sys.exit(f"No districts for '{STATE}' in districts_base.csv")
rep = {}

def load(path, prefix):
    a, b = (f"{prefix}_age_5_17", f"{prefix}_age_17_")
    df = pd.read_csv(path, dtype=str, encoding="utf-8-sig")
    if not {a, b, "date", "state", "district", "pincode"}.issubset(df.columns): sys.exit(f"{path}: unexpected columns {list(df.columns)}")
    n0 = len(df); df = df[df.state.str.strip().str.lower() == STATE.lower()]
    df["dup"] = df.duplicated(keep="first")
    df["dt"] = pd.to_datetime(df.date, format="%d-%m-%Y", errors="coerce")
    df["pin"] = pd.to_numeric(df.pincode, errors="coerce")
    for c in (a, b): df[c] = pd.to_numeric(df[c], errors="coerce").fillna(0)
    df["dk"] = df.district.str.strip().map(lambda d: keys.get(slug(d)))
    unmatched = sorted(df[df.dk.isna()].district.str.strip().unique())
    after = int((df.dt > pd.Timestamp(LAST_DAY)).sum())
    df = df[df.dt.notna() & (df.dt <= pd.Timestamp(LAST_DAY)) & (df.pin >= 100000) & df.dk.notna()].copy()
    df["month"] = df.dt.dt.strftime("%Y-%m")
    rep[prefix] = {"rows_in": n0, "rows_used": int(len(df)), "exact_duplicates": int(df.dup.sum()), "rows_after_last_day": after, "unmatched_districts": unmatched}
    dd = df[~df.dup]
    g_all = df.groupby(["dk", "month"]).agg(rows=(a, "size"), a_all=(a, "sum"), b_all=(b, "sum"), days=("dt", "nunique"))
    g_dd = dd.groupby(["dk", "month"]).agg(a_dd=(a, "sum"), b_dd=(b, "sum"), rows_dd=(a, "size"))
    out = g_all.join(g_dd, how="left").reset_index(); out["dup_rows"] = out.rows - out.rows_dd.fillna(0)
    pm = dd.assign(n=dd[a] + dd[b]).groupby(["pin", "dk", "month"]).n.sum().rename(prefix).reset_index()
    pr = df.groupby(["pin", "dk"]).size().rename("rows").reset_index()
    ren = {"a_all": f"{prefix}_5_17_all", "b_all": f"{prefix}_17p_all", "a_dd": f"{prefix}_5_17", "b_dd": f"{prefix}_17p", "rows": f"{prefix}_rows", "rows_dd": f"{prefix}_rows_dd", "dup_rows": f"{prefix}_dup_rows", "days": f"{prefix}_days"}
    return out.rename(columns=ren), pm, pr

bio, pmb, prb = load(BIO, "bio"); demo, pmd, prd = load(DEMO, "demo")
for p in ("bio", "demo"):
    r = rep[p]; print(f"{STATE} {p}: {r['rows_in']:,} rows, {r['rows_used']:,} used, {r['exact_duplicates']:,} exact duplicates, {r['rows_after_last_day']:,} after {LAST_DAY} left out" + (f", UNMATCHED districts {r['unmatched_districts']}" if r["unmatched_districts"] else ""))

# district_monthly.csv
M = bio.merge(demo, on=["dk", "month"], how="outer").rename(columns={"dk": "district_key"})
M["total_updates"] = M[["bio_5_17", "bio_17p", "demo_5_17", "demo_17p"]].sum(axis=1, min_count=1)
M["total_updates_all_rows"] = M[["bio_5_17_all", "bio_17p_all", "demo_5_17_all", "demo_17p_all"]].sum(axis=1, min_count=1)
M["partial_month"] = M.month.isin(PARTIAL_MONTHS); M["state"] = STATE; M["state_truncated"] = False
dmp = os.path.join(B, "district_monthly.csv"); old = pd.read_csv(dmp)
o = old[old.state == STATE].groupby("month")[["bio_5_17", "bio_17p", "demo_5_17", "demo_17p"]].sum()
n = M.groupby("month")[["bio_5_17", "bio_17p", "demo_5_17", "demo_17p"]].sum()
cmp = pd.DataFrame({"bio before": o.bio_5_17 + o.bio_17p, "bio after": n.bio_5_17 + n.bio_17p, "demo before": o.demo_5_17 + o.demo_17p, "demo after": n.demo_5_17 + n.demo_17p}).fillna(0).astype(int)
print("\nState totals by month (de-duplicated):\n" + cmp.to_string())
M = M[old.columns]
if not DRY: backup(dmp); pd.concat([old[old.state != STATE], M]).sort_values(["district_key", "month"]).to_csv(dmp, index=False)

# pin_monthly.csv
pmp = os.path.join(B, "pin_monthly.csv"); PM = pd.read_csv(pmp, dtype={"pin": str})
new_pm = pmb.merge(pmd, on=["pin", "dk", "month"], how="outer"); new_pm["total"] = new_pm[["bio", "demo"]].sum(axis=1, min_count=1)
new_pm = new_pm.rename(columns={"dk": "district_key"}); new_pm["pin"] = new_pm.pin.astype(int).astype(str)
if not DRY: backup(pmp); pd.concat([PM[~PM.district_key.isin(keys.values())], new_pm[PM.columns]]).sort_values(["pin", "month"]).to_csv(pmp, index=False)

# pin_district.csv: PINs of this state get their main district from the complete records
pdp = os.path.join(B, "pin_district.csv"); PD = pd.read_csv(pdp, dtype={"pin": str})
pp = pd.concat([prb, prd]).groupby(["pin", "dk"]).rows.sum().reset_index().sort_values(["pin", "rows"], ascending=[True, False])
tot = pp.groupby("pin").rows.sum(); top = pp.drop_duplicates("pin").set_index("pin")
NP = pd.DataFrame({"pin": top.index.astype(int).astype(str), "district_key": top.dk.values, "share": (top.rows / tot.reindex(top.index)).round(4).values, "n_districts": pp.groupby("pin").dk.nunique().reindex(top.index).values})
# A PIN already assigned to a district of another state keeps that assignment: some records carry
# neighbouring-state PIN codes, and they must not pull the PIN away from its own state.
foreign = PD[~PD.district_key.isin(keys.values())].pin
NP = NP[~NP.pin.isin(foreign)]
keep = PD[~PD.pin.isin(NP.pin)]
print(f"\nPINs: {len(NP):,} in the complete records ({int((NP.n_districts > 1).sum())} span more than one district)")
if not DRY: backup(pdp); pd.concat([keep, NP]).sort_values("pin").to_csv(pdp, index=False)

# districts_base.csv, build_report.json, config.py
if not DRY:
    bp = os.path.join(B, "districts_base.csv"); backup(bp); base.loc[base.state == STATE, "state_truncated"] = False; base.to_csv(bp, index=False)
    rp = os.path.join(B, "build_report.json"); backup(rp); R = json.load(open(rp)); R.setdefault("state_replacements", {})[STATE] = {**rep, "last_day": LAST_DAY, "files": [os.path.basename(BIO), os.path.basename(DEMO)]}; json.dump(R, open(rp, "w"), indent=1)
    cp = os.path.join(PROJECT, "pipeline", "config.py"); s = open(cp, encoding="utf-8").read()
    left = sorted(x for x in TRUNCATED_STATES if x != STATE)
    s2 = re.sub(r"TRUNCATED_STATES\s*=\s*\{[^}]*\}|TRUNCATED_STATES\s*=\s*set\(\)", "TRUNCATED_STATES = " + ("{" + ", ".join(f'"{x}"' for x in left) + "}" if left else "set()"), s, count=1)
    if s2 != s: backup(cp); open(cp, "w", encoding="utf-8").write(s2)
    print(f"\nDone. {STATE} is now marked complete. TRUNCATED_STATES = {left or 'none'}. Next: python pipeline/run_all.py")
else:
    print("\nDry run: nothing written.")
