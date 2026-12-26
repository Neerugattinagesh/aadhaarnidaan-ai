"""AadhaarNidaan AI v9 - diagnosis pipeline configuration. Every path can be overridden with an environment variable."""
import os
HERE = os.path.dirname(os.path.abspath(__file__)); PROJECT = os.path.normpath(os.path.join(HERE, ".."))
E = os.environ.get
PATHS = {
    "mandal_db":        E("AN_MANDAL_DB", "/home/claude/work/db/aadhaarnidaan.sqlite"),            # village / mandal master built in the data-integration phase
    "package":          E("AN_PACKAGE", "/home/claude/work/pkg_out/AadhaarNidaan_Mandalwise_Data_Package"),                              # mandal-wise data package (unzipped)
    "update_arrays":    E("AN_UPDATE_ARRAYS", "/home/claude/work/xl"),                             # bio.npz / demo.npz + *.audit.json (streamed from the two update workbooks)
    "enrolment_csv":    E("AN_ENROLMENT_CSV", "/mnt/user-data/uploads/all_indiaenrollmentData_4.csv"),
    "v8_states_dir":    E("AN_V8_STATES", os.path.join(PROJECT, "public", "data", "states")),     # cleaned centre list from v8 (centre intelligence)
    "weather_csv":      E("AN_WEATHER_CSV", os.path.join(PROJECT, "data", "external", "weather_monthly.csv")),  # optional; produced by scripts/fetch-weather.py
    "out":              E("AN_DIAG_OUT", os.path.join(PROJECT, "public", "data", "diagnosis")),
    "build":            E("AN_BUILD", os.path.join(PROJECT, "pipeline", "build")),
}
PARTIAL_MONTHS = {"2026-10"}          # last month has only 16 days of records
BASELINE_YEAR = "2025"                # 12 complete months; 2026 provenance is marked "to be confirmed"
TRUNCATED_STATES = set()   # source sheets stop at Excel's 1,048,575-row limit (both workbooks)
# ---- thresholds quoted from the project report (all editable here, none hidden in code)
THRESHOLDS = {
    "anomaly_drop_pct": 25.0,            # report: unusual drop >= 25% vs trailing monthly average
    "anomaly_robust_z": -2.5,            # and statistically unusual vs the district's own history
    "trailing_months": 3,
    "common_mode_pp": 10.0,              # district drop within 10 pp of the national drop = common pattern
    "min_history_months": 3,
    "hypothesis_supported": 0.60, "hypothesis_plausible": 0.35, "min_evidence_completeness": 0.50,
    "network_min_tests": 200, "network_low_percentile": 10, "centre_low_percentile": 25,
    "school_camp_min_students": 150, "school_far_from_centre_km": 5.0,
    "urban_dominated_share": 0.60,       # < 60% of a district's activity in PINs that have mapped villages
    "forecast_decline_pct": 15.0,
    "pin_drop_high_pct": 25.0, "pin_drop_review_pct": 10.0, "pin_surge_pct": 50.0, "pin_min_volume": 30, "pin_vs_national_pp": 10.0, "pin_moved_share": 0.6,   # PIN-level status rules (last complete month vs mean of the 3 months before it); pin_moved_share: share of a PIN's fall that must reappear under other districts to count as 'records moved'
}
DCRI_WEIGHTS = {"access": 0.20, "structural_activity": 0.20, "instability": 0.15, "forecast": 0.15, "network": 0.15, "child_mbu": 0.15}
