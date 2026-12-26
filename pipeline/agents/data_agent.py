"""Agent 1 - Data Agent: finds and loads the datasets, records exactly what was ingested and what is missing."""
import os, json
from config import PATHS
def run(ctx):
    r = ctx.build_report; ok = lambda p: os.path.exists(p); xp = os.path.join(PATHS["build"], "extras_report.json"); X = json.load(open(xp)) if ok(xp) else {}; en = X.get("enrolment"); sc = X.get("secc")
    sources = [
        {"id": "update_biometric", "name": "UIDAI biometric update records (workbook)", "status": "IN_USE", "rows_in": r["bio_rows_in"], "rows_used": r["bio_rows_used"], "exact_duplicates": r["bio_exact_duplicates"], "note": "daily records by PIN; district as recorded by UIDAI"},
        {"id": "update_demographic", "name": "UIDAI demographic update records (workbook)", "status": "IN_USE", "rows_in": r["demo_rows_in"], "rows_used": r["demo_rows_used"], "exact_duplicates": r["demo_exact_duplicates"], "note": "daily records by PIN"},
        ({"id": "enrolment", "name": "UIDAI new enrolment master (national)", "status": "IN_USE", "rows_in": en["rows_in"], "exact_duplicates": en["exact_duplicate_rows_removed"], "note": f"{en['districts_with_enrolment']} districts, {en['months'][0]} to {en['months'][1]}; exact duplicate rows removed; age bands 0-5, 5-17, 18+; the typo state label 'Andra' was read as Andhra Pradesh"} if en else {"id": "enrolment", "name": "UIDAI new enrolment records", "status": "PARTIAL", "rows_in": r["enrolment_rows"], "note": "Karnataka, Kerala, Ladakh and Lakshadweep only"}),
        ({"id": "secc", "name": "SECC 2011-12 socio-economic context (SHRUG v2.2, rural + urban)", "status": "IN_USE", "note": f"context only, not in the priority score; 2011 district codes; {sc['by_reliability']}; licence CC BY-NC-SA 4.0 (non-commercial)"} if sc else {"id": "secc", "name": "SECC socio-economic context", "status": "PENDING", "note": "not built"}),
        {"id": "census_2011", "name": "Census 2011 population and age 0-6 (village level) + 2025 estimates", "status": "IN_USE", "note": "2025 values are estimates; rural villages and 3,093 census towns only"},
        {"id": "pincode_directory", "name": "PIN -> district mapping", "status": "IN_USE", "note": f"derived from UIDAI records: {r['pins_with_district']:,} PINs, {r['pins_spanning_districts']:,} span more than one district; no official India Post / LGD directory supplied"},
        {"id": "migration_d13", "name": "Census 2011 D-13 migration", "status": "PARTIAL", "note": "state level only"},
        {"id": "telecom", "name": "Network quality (Ookla Open Data Q4 2024)", "status": "PARTIAL", "note": "crowd-sourced speed tests placed in districts; TRAI/DoT coverage data not supplied; fixed vs mobile not stated"},
        {"id": "udise", "name": "School records (UDISE-style file)", "status": "IN_USE", "note": "provenance undocumented; used for MBU camp candidates"},
        {"id": "centres", "name": "Aadhaar centre list (cleaned in v8)", "status": "IN_USE", "note": "operating status, hours and transaction logs not in the file"},
        {"id": "weather", "name": "Open-Meteo weather", "status": "READY" if ok(PATHS["weather_csv"]) else "PENDING", "note": "connector scripts/fetch-weather.py provided; no weather values were available in this build"},
        {"id": "sdg", "name": "NITI Aayog SDG India Index", "status": "PENDING", "note": "not supplied"},
        {"id": "rbi_pmjdy", "name": "RBI statistics / PMJDY", "status": "PENDING", "note": "not supplied"},
        {"id": "scheme_rollout", "name": "PDS / DBT scheme rollout calendar", "status": "PENDING", "note": "not supplied"},
        {"id": "authentication", "name": "UIDAI authentication data", "status": "PENDING", "note": "not supplied"},
        {"id": "ekyc", "name": "UIDAI e-KYC data", "status": "PENDING", "note": "not supplied"},
        {"id": "mbu", "name": "Child / Mandatory Biometric Update counts", "status": "PENDING", "note": "update files have bands 5-17 and 17+ only; MBU-specific counts and single-year ages not supplied"}]
    return {"sources": sources, "districts": int(len(ctx.D)), "months": ctx.months, "complete_months": ctx.complete, "partial_months": [m for m in ctx.months if m not in ctx.complete],
            "link_methods": {k: r[k] for k in ["village_by_name", "village_by_mandal_mode", "village_by_pin", "villages_unmapped", "centres_linked_by_pin", "centres_linked_by_names", "school_district_methods", "ookla_tiles_in_districts", "ookla_tiles_unlinked_to_district"] if k in r}}
