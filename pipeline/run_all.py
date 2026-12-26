"""python run_all.py   -> rebuilds public/data/diagnosis/ from pipeline/build/ (run build/build_district_base.py first). Re-run whenever new monthly data arrive (continuous monitoring)."""
import sys, os, json, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from orchestrator import run_all
if __name__ == "__main__":
    t = time.time(); r = run_all(); n = r["national"]; print(f"done in {time.time()-t:.0f}s: {n['districts']} districts, {n['ranked']} ranked, tiers {n['tiers']}, anomalies {n['anomaly_counts']}")
    # Re-apply newer state enrolment files (pipeline/build/enrolment_refreshes.json, written by build/update_state_enrolment.py),
    # because the rebuild above restores the original enrolment review and holder figures.
    import subprocess
    here = os.path.dirname(os.path.abspath(__file__)); rp = os.path.join(here, "build", "enrolment_refreshes.json")
    for state, csv in (json.load(open(rp)).items() if os.path.exists(rp) else []):
        if not os.path.exists(csv): print(f"enrolment refresh for {state} skipped: {csv} not found"); continue
        out = subprocess.run([sys.executable, os.path.join(here, "build", "update_state_enrolment.py"), csv, state], capture_output=True, text=True)
        print(f"enrolment refresh re-applied for {state}" if out.returncode == 0 else f"enrolment refresh for {state} FAILED:\n{out.stderr[-500:]}")
