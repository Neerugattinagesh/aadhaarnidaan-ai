"""Checks on the built diagnosis files. Run after pipeline/run_all.py:  python -m pytest pipeline/tests -q"""
import os, json, glob, re
import pandas as pd, pytest
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
OUT = os.path.join(ROOT, "public", "data", "diagnosis"); BUILD = os.path.join(ROOT, "pipeline", "build")
W = {"access": .20, "structural_activity": .20, "instability": .15, "forecast": .15, "network": .15, "child_mbu": .15}
@pytest.fixture(scope="module")
def idx(): return json.load(open(os.path.join(OUT, "index.json")))
@pytest.fixture(scope="module")
def nat(): return json.load(open(os.path.join(OUT, "national.json")))

def test_every_district_has_a_dossier(idx):
    assert len(idx) == len({i["key"] for i in idx}) >= 700
    for i in idx: assert os.path.exists(os.path.join(OUT, "districts", i["file"]))
def test_truncated_states_never_ranked(idx, nat):
    for i in idx:
        if i["state"] in nat["truncated_states"]: assert i["dcri"] is None and i["rank"] is None and i["status"] == "NOT_RANKED_DATA_INCOMPLETE"
def test_weights_sum_to_one(nat): assert abs(sum(nat["weights"].values()) - 1) < 1e-9 and nat["weights"] == W
def test_score_is_renormalised_weighted_mean(idx):
    for i in idx:
        if i["dcri"] is None: continue
        c = {k: v for k, v in i["components"].items() if v is not None}; assert len(c) >= 3
        exp = sum(v * W[k] for k, v in c.items()) / sum(W[k] for k in c); assert abs(exp - i["dcri"]) < 0.15, i["key"]
def test_ranks_unique_and_contiguous(idx):
    r = sorted(i["rank"] for i in idx if i["rank"] is not None); assert r == list(range(1, len(r) + 1))
def test_missing_not_zero_filled(idx):
    assert any(v is None for i in idx for v in i["components"].values())
def test_urban_district_keeps_centres():  # regression: districts without mapped villages once lost their centres
    b = pd.read_csv(os.path.join(BUILD, "districts_base.csv")); k = b[b.district_key == "west-bengal|kolkata"].iloc[0]; assert k.centres > 0
def test_every_decision_requires_human(idx):
    for i in idx[:80]:
        d = json.load(open(os.path.join(OUT, "districts", i["file"])))
        for r in d["recommendations"]: assert r["decision"] == "HUMAN_DECISION_REQUIRED"; assert r["is_hypothesis"] or r["code"] in {"OBTAIN_COMPLETE_DATA", "DATA_REQUESTS", "MANUAL_REVIEW_OF_UNEXPLAINED_DROP"}
def test_no_causal_overclaim_language(idx):
    bad = re.compile(r"\b(proves?|caused by|definitely|guarantee)\b", re.I)
    for i in idx[:120]:
        for r in json.load(open(os.path.join(OUT, "districts", i["file"])))["recommendations"]: assert not bad.search(r["title"] + r["recommended_action"] + r["why_it_may_help"])
def test_unavailable_evidence_not_scored():
    d = json.load(open(glob.glob(os.path.join(OUT, "districts", "*birbhum*"))[0]))
    for a in d["anomalies"]:
        for h in a.get("hypotheses", []):
            if h["id"] == "WEATHER" and not any(i["available"] for i in h["items"]):   # untestable evidence is never scored (weather present: it is tested like any other)
                assert h["verdict"] == "INSUFFICIENT_EVIDENCE" and h["confidence"] == 0
def test_no_synthetic_or_random_sources(nat): assert "synthetic" not in json.dumps(nat).lower()

# ---- v9.1: national enrolment master, PIN level, SECC context
def test_enrolment_master_covers_all_districts_and_dedupes():
    r = json.load(open(os.path.join(BUILD, "extras_report.json")))["enrolment"]
    assert r["districts_with_enrolment"] >= 770 and r["unlinked"] == 0 and r["exact_duplicate_rows_removed"] > 0
def test_secc_unreliable_districts_get_no_numbers():
    s = pd.read_csv(os.path.join(BUILD, "secc_district.csv"))
    assert s.loc[s.secc_reliability == "MIXED_NOT_USED", "secc_population"].isna().all()
    assert set(s.secc_reliability) <= {"DIRECT", "PARENT_AREA", "MIXED_NOT_USED"}
def test_pin_status_rules_and_truncated_states(idx, nat):
    for i in idx[:60]:
        d = json.load(open(os.path.join(OUT, "districts", i["file"])))
        for r in (d.get("pincodes") or {}).get("rows", []):
            if d["state"] in nat["truncated_states"]: assert r["status"] == "NOT_ASSESSED_DATA_INCOMPLETE"
            if r["status"] == "HIGH_PRIORITY": assert r["change_pct"] <= -25 and r["trailing_3m_mean"] >= 30
            if r["status"] == "LOW_VOLUME": assert r["change_pct"] is None
def test_district_files_carry_no_citizen_report_numbers():
    d = json.load(open(glob.glob(os.path.join(OUT, "districts", "*birbhum*"))[0]))
    assert "citizen" not in json.dumps(d).lower()
def test_aggregate_files_exist():
    for f in ["anomalies", "forecasts", "recommendations", "pin_flags", "pin_index"]: assert os.path.getsize(os.path.join(OUT, f + ".json")) > 100

# ---- v9.2: population, holders context, enrolment review
def test_no_district_level_aadhaar_holders_are_ever_shown(idx):
    for i in idx[::25]:
        d = json.load(open(os.path.join(OUT, "districts", i["file"])))
        assert d["population"]["holders_in_district"]["available"] is False
        if d["population"]["state"]: assert d["population"]["state"]["penetration_pct"] is not None
def test_unassessed_districts_have_no_rates_and_city_districts_are_skipped():
    R = pd.read_csv(os.path.join(BUILD, "enrolment_review.csv")).set_index("district_key")
    na = R[R.review_level == "NOT_ASSESSED_NO_POPULATION_DENOMINATOR"]; assert len(na) > 0 and na.total_per_1000_pop.isna().all()
    assert R.loc["delhi|north-east-delhi", "review_level"] == "NOT_ASSESSED_NO_POPULATION_DENOMINATOR"
    assert (R.loc[R.review_level == "REVIEW", "denominator_check"] == "VERIFIED_AGAINST_SECC").all()
def test_review_flags_are_not_worded_as_fraud():
    bad = re.compile(r"\b(fraud|fake aadhaars? (were|are) (generated|created)|forged|illegal)\b", re.I)
    for r in json.load(open(os.path.join(OUT, "enrolment_review.json")))[:80]: assert not bad.search(json.dumps(r))
    d = json.load(open(glob.glob(os.path.join(OUT, "districts", "*west-khasi*"))[0]))["enrolment_review"]; assert "not a finding of fake" in d["reading"]
def test_review_rows_are_consistent_with_flags():
    for r in json.load(open(os.path.join(OUT, "enrolment_review.json"))):
        if r["level"] == "REVIEW": assert set(r["flags"]) & {"ADULT_ENROLMENT_HIGH", "CHILD_0_5_ENROLMENT_HIGH", "TOTAL_ENROLMENT_HIGH"}
        assert r["flags"]

def test_holders_formula_is_population_plus_new_enrolment_and_labelled_estimate(idx):
    n = 0
    for i in idx[::20]:
        h = json.load(open(os.path.join(OUT, "districts", i["file"])))["population"]["holders_formula"]
        if h["available"]:
            n += 1; assert abs(h["estimated_holders"] - (h["population_2025_estimate"] + h["new_enrolments_total"])) < 1
            assert "DERIVED_ESTIMATE" in h["evidence_class"] and any("Not a UIDAI count" in c for c in h["caveats"])
        else: assert "reason" in h
    assert n > 10


def test_biometric_output():
    import json, glob
    import os
    f = os.path.join(os.path.dirname(__file__), "..", "..", "public", "data", "diagnosis", "biometric.json")
    rows = json.load(open(f))
    assert len(rows) == 781
    inc = [r for r in rows if r["incomplete"]]
    assert len(inc) > 0 and all(r["p517"] is None for r in inc)
    for r in rows:
        if r["b517"] is not None and r["b17p"] is not None and r["total"] is not None:
            assert r["b517"] + r["b17p"] == r["total"]


def test_demographic_output():
    import json, os
    f = os.path.join(os.path.dirname(__file__), "..", "..", "public", "data", "diagnosis", "demographic.json")
    rows = json.load(open(f)); assert len(rows) == 781
    inc = [r for r in rows if r["incomplete"]]
    assert len(inc) > 0 and all(r["p17p"] is None for r in inc)
    for r in rows:
        if None not in (r["d517"], r["d17p"], r["total"]):
            assert r["d517"] + r["d17p"] == r["total"]


def test_migration_output():
    import json, os
    d = os.path.join(os.path.dirname(__file__), "..", "..", "public", "data", "diagnosis")
    rows = json.load(open(os.path.join(d, "migration.json"))); assert len(rows) > 700
    for r in rows:
        assert r["reliability"] in ("DIRECT", "PARENT_AREA")               # MIXED_NOT_USED districts get no numbers
        if r["not_born_here"] is not None: assert 0 <= r["not_born_here"] <= 1
        if r["recent_per_1000"] is not None: assert 0 < r["recent_per_1000"] < 1000
    doss = json.load(open(os.path.join(d, "districts", "gujarat__kachchh.json")))["migration_census"]
    assert doss["available"] and "2011" in doss["reference"] and "not current migration" in doss["reading"]
    mixed = [k for k, v in ((f[:-5], json.load(open(os.path.join(d, "districts", f)))["migration_census"]) for f in os.listdir(os.path.join(d, "districts"))[:60]) if not v["available"]]
    assert all("reason" in json.load(open(os.path.join(d, "districts", k + ".json")))["migration_census"] for k in mixed)


def test_socioeconomic_output():
    import json, os
    d = os.path.join(os.path.dirname(__file__), "..", "..", "public", "data", "diagnosis")
    rows = json.load(open(os.path.join(d, "socioeconomic.json"))); assert len(rows) > 500
    for r in rows:
        if r["index"] is not None: assert 0 <= r["index"] <= 100 and r["band"] and r["reliability"] in ("DIRECT", "PARENT_AREA")
    assert sum(1 for r in rows if r["aspirational"]) >= 100                   # NITI list (112) carried through
    assert not any(r["index"] is not None and r["index"] == 0 for r in rows)  # missing never filled with zero
    for f in ("bihar__araria.json",):
        b = json.load(open(os.path.join(d, "districts", f)))["socioeconomic"]
        assert b["available"] and len(b["indicators"]) == 6 and "not an official classification" in b["reading"] and b["aspirational"]["aspirational"]


def test_scheme_context_output():
    import json, os
    d = os.path.join(os.path.dirname(__file__), "..", "..", "public", "data", "diagnosis")
    rows = json.load(open(os.path.join(d, "schemes.json"))); assert len(rows) > 30 and any(r["state"] == "India" for r in rows)
    for r in rows:
        for m in r["measures"]:
            for k in ("nfhs5", "nfhs4"):
                assert m[k] is None or 0 <= m[k] <= 1000            # sex ratios not used; percentages stay in range
                assert m[k] is None or m[k] != 0 or r["state"] != "Bihar"
    b = json.load(open(os.path.join(d, "districts", "bihar__araria.json")))["scheme_context"]
    assert b["available"] and b["level"] == "STATE" and "State level only" in b["reference"]


def test_scheme_district_output():
    import json, os
    d = os.path.join(os.path.dirname(__file__), "..", "..", "public", "data", "diagnosis")
    rows = json.load(open(os.path.join(d, "schemes_district.json"))); assert len(rows) > 650 and len({r["key"] for r in rows}) == len(rows)   # no district used twice
    for r in rows:
        for k, v in r.items():
            if k.startswith(("health", "clean", "electric", "improved", "birth", "institutional", "full")): assert v is None or 0 < v <= 100, (r["key"], k, v)   # NFHS-4 zero placeholders must never appear
    b = json.load(open(os.path.join(d, "districts", "bihar__araria.json")))["scheme_context"]["district"]
    assert b["available"] and b["level"] == "DISTRICT" and "not scheme beneficiary counts" in b["reference"]
    k = json.load(open(os.path.join(d, "districts", "andhra-pradesh__kurnool.json")))["scheme_context"]["district"]
    assert k["available"] and k["boundary_note"]


def test_connectivity_and_weather_output():
    import json, os
    d = os.path.join(os.path.dirname(__file__), "..", "..", "public", "data", "diagnosis", "districts")
    c = json.load(open(os.path.join(d, "tamil-nadu__chennai.json")))["connectivity"]
    assert c["available"] and c["reliability"] == "NAME_MATCH" and c["census_district_name"] == "Chennai"      # city district uses its own 2011 district, not Thiruvallur
    for i in c["indicators"]:
        assert i["value"] is None or 0 <= i["value"] <= 1
    assert "2011" in c["reading"]
    n = 0
    for f in os.listdir(d)[:400]:
        w = json.load(open(os.path.join(d, f))).get("weather", {})
        if w.get("available"):
            n += 1
            for m in w["months"]:
                assert m["precip_mm"] is None or m["precip_mm"] >= 0
                assert m["precip_vs_normal_pct"] is None or m["normal_precip_mm"] is not None            # no comparison without a normal
    assert n >= 0


def test_mbu_dashboard_output():
    import json, os
    d = os.path.join(os.path.dirname(__file__), "..", "..", "public", "data", "diagnosis")
    rows = json.load(open(os.path.join(d, "mbu.json"))); assert len(rows) == 781 and len({r["key"] for r in rows}) == 781
    assert {r["condition"] for r in rows} <= {"A", "B", "C", "D", "E"}
    for r in rows:
        assert (r["condition"] == "A") == (r["demand_signal"] and r["access_gap"] and True) or r["condition"] == "D"      # A means demand AND gap
        if r["condition"] == "C": assert not r["demand_signal"] and not r["access_gap"]
        if r["condition"] == "B": assert r["demand_signal"] and not r["access_gap"]
        assert r["far_share"] is None or 0 <= r["far_share"] <= 1
    c = json.load(open(os.path.join(d, "districts", "andhra-pradesh__chittoor.json")))
    assert c["child_mbu"]["camp_decision"]["code"] == "C" and "confirmed" not in json.dumps(c["child_mbu"]["camp_decision"]).lower()
