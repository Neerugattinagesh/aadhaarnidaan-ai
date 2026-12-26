# AadhaarNidaan AI v9 — district-wise diagnosis (extends the v8 centre intelligence)

New in v9: 781 districts, eleven analysis steps from the project report, a District Coverage Risk Index (DCRI, a prioritisation score), per-district dossiers, and new pages under **District diagnosis** (`/diagnosis`, `/diagnosis/<state>|<district>`, `/diagnosis/about`). All v8 centre/PIN dashboards are unchanged and linked from each district.

## Run
1. Put the inputs where `pipeline/config.py` points (or set `AN_*` environment variables): mandal database, mandal package, streamed update arrays (`xlsx_stream_to_arrays.py`), enrolment CSV, v8 `public/data/states`.
2. `python pipeline/build/build_district_base.py` then `python pipeline/run_all.py` (about 2 min + 30 s) → writes `public/data/diagnosis/`.
3. `python -m pytest pipeline/tests -q`, then `npm install && npm run build`.
Re-run step 2 whenever new monthly files arrive.

## Honest limits
- DCRI ranks where to look first; it is not Aadhaar coverage. No Aadhaar-holder counts below state level exist in the supplied data.
- Tamil Nadu and Uttar Pradesh sheets stop at Excel's 1,048,575-row limit → 113 districts not ranked. 9 more have too few components.
- Enrolment data cover Karnataka, Kerala, Ladakh, Lakshadweep only. Child-MBU is a proxy (bands 5–17/17+).
- Weather, SDG, RBI, scheme, authentication and e-KYC data were not supplied: those hypotheses show "insufficient evidence".
- 2025 population values are estimates (rural villages and census towns only). Ookla file: fixed vs mobile unknown. PINs unverified.
- Every recommendation is a hypothesis marked "human decision required". The v8 `*random*` test files are not used.

## v9.1 — new data and the redesigned interface
- **Enrolment master (national):** `ENROLLMENT_DATA_MASTER.csv` (8.27M rows, 37 state labels, 2025-01 to 2026-10) replaces the four-state file. 394,952 exact duplicate rows are removed; "Andra" is read as Andhra Pradesh; all rows link to a district.
- **SECC 2011-12 (SHRUG v2.2, rural + urban):** district context (SC/ST share, children, education, housing). It is mapped through 2011 census district codes: 525 districts DIRECT, 221 PARENT_AREA (numbers describe the older, larger district), 25 MIXED and shown as unavailable (for example Tirupati, formed from several 2011 districts). Context only, not in the priority score. Licence CC BY-NC-SA 4.0: non-commercial use.
- **PIN level:** monthly updates by PIN, status rules in `pipeline/config.py` (fell 25%+ and 10 points more than India = high priority). PIN boundaries do not exist in the data, so the map uses points.
- **Citizen reports:** no feed was supplied; the page and KPI cards say so instead of showing numbers.
- Run order: `build_district_base.py` → `build_district_extras.py` → `run_all.py`. Extra inputs: set `AN_EXTRA` to the folder holding `x1/` (rural SECC), `x2/` (urban SECC), `x3/` (enrolment master) or the `AN_ENROLMENT_MASTER` variable.

## v9.2 — population, Aadhaar holders and the enrolment review
- **People per district:** Census 2011 (mapped), 2025 estimate (mapped), SECC 2011-12 (rural + urban, where the district maps cleanly). The Census/estimate numbers cover rural villages and census towns only, so they under-count city districts.
- **Aadhaar holders:** not available below state level. The district page shows UIDAI's state figure (holders, projected population, saturation as of 28 Feb 2026) and says plainly that a district figure does not exist in the data. Supply UIDAI district saturation data and it can be plugged in.
- **Enrolment Review** (`build/build_enrolment_review.py`): last-12-month new enrolments per 1,000 estimated people, adults 18+, and ages 0-5, each compared with all other districts (robust z >= 3 and at least 2x the India median), plus concentration in 3 PINs, one-month spikes and exact-duplicate share. Only districts whose population could be checked against SECC are assessed (587 of 781). It is a review queue, **not evidence of fake Aadhaars**: that needs UIDAI's biometric de-duplication and operator/rejection records. Where state saturation is low (for example Meghalaya, 84%), adult enrolment is expected backlog and the page says so.
- Run order: base → extras → `build_enrolment_review.py` → `run_all.py`.

## v9.3 — Aadhaar holders (your definition)
`Aadhaar holders (estimated) = estimated 2025 population + all new enrolments in the enrolment master` (2025-01 to 2026-10, exact duplicates removed). It is labelled DERIVED_ESTIMATE everywhere, never shown as a UIDAI count, and the district page checks it against UIDAI's published state totals (for example West Bengal 88%, Meghalaya 107%, Kerala 95%). It under-counts city districts (no statutory-town population) and can double-count (the population estimate already includes children born in 2025; deaths and deactivations are not subtracted). Districts with no mapped population show "not available".

## v9.4 – Biometric master
`pipeline/build/convert_biometric_master.py <csv> <out_dir>` converts BIOMETRIC_MASTER_DATA to `bio.npz` (+ audit and `biometric_master_check.json`). The master holds the same records as the earlier workbook, so existing figures did not change. Tamil Nadu and Uttar Pradesh remain cut at 1,048,575 rows: their counts are lower bounds and no rates are shown (113 districts). Bands are 5–17 and 17+; the 5–17 count is a proxy for child updates (ages 5 and 15 cannot be isolated). New: district "Biometric updates" panel, national `/diagnosis/biometric` page, `biometric.json`.

## v9.5 – Demographic master
`pipeline/build/convert_demographic_master.py <csv> <out_dir>` converts DEMOGRAPHIC_MASTER_DATA to `demo.npz` (+ audit and `demographic_master_check.json`). The master (11,864,407 rows, no blank rows) matches the earlier workbook exactly in every month, so no figures changed. Tamil Nadu and Uttar Pradesh remain cut at 1,048,575 rows.
v9.5 also surfaces the data: district "Demographic updates" panel, national `/diagnosis/demographic` page, `demographic.json`, and `demographic`/`demographic_national` blocks in the dossiers and national.json. Re-run `python run_all.py` to rebuild.

## v9.6 – Search, state pages, offline assistant, landing flow
- Search box: states, districts and PINs in one list; tolerates typos ("chitoor"), partial names and "district state" in any order; keyboard arrows + Enter.
- New state pages `/diagnosis/state` and `/diagnosis/state/<state>` (districts ranked, tiers, population, holders estimate).
- "Ask Nidaan" now answers from the built district files in the browser (no server needed): population, holders (estimate), enrolment review, biometric, demographic, PINs, forecast, priority lists. The old server (`npm run agent`) is used only if a question is not about districts.
- Flow: landing page (with search) -> Login -> district dashboard. Searching before login returns you to that district after login.

v9.7: the landing page numbers and mini charts are now computed from the built district data (no illustrative figures).

v9.8: Ask Nidaan understands state-level questions (holders, high-priority counts, review, biometric, demographic, PINs), state abbreviations (AP, TN, UP...), and Telugu/Hindi keywords and state names; it no longer guesses a district from a fragment of another word.

v9.9: State Intelligence: India map by priority, per-state map (dots sized by population, colour by any risk factor), risk-factor bars against the India average, and signals to check.

v9.10: Login: sessions from older versions are ignored, "Remember me" is off by default (session ends when the tab closes; if ticked, 12 hours), so the login page shows again.

## v9.11 – Weather (open data)
`npm run weather` (or `python scripts/fetch-weather.py`) downloads Open-Meteo historical weather (ERA5, free, no key, CC BY 4.0) for every district's median school location, 2021 to the last complete month. It writes `data/external/weather_monthly.csv` (read by the Evidence Agent after `python pipeline/run_all.py`) and `public/data/diagnosis/weather.json` (read by the district page's Weather panel immediately). Months with under 80% of days returned are left empty, never zero. Resumable; `--limit 30` tries a few districts first; `--selftest` runs offline.

v9.12: `npm run census-migration` downloads the Census 2011 D-series migration tables (all states) into data/raw/census_migration; upload that folder (zipped) to have it matched to districts. Parsing not yet tested against the live site.

## v9.12 – Migration (Census 2011, all states)
`scripts/fetch-census-migration.py` downloaded the D-series tables from censusindia.gov.in (268 MB, kept in data/raw/census_migration, not in the zip). `pipeline/build/build_migration.py` parses D-01 (place of birth) and D-02 (last residence, duration) for 640 census districts and maps them to current districts with the SECC crosswalk: DIRECT 525, PARENT_AREA 221 (older, larger district), MIXED_NOT_USED 25 (no numbers); 746 of 781 districts have figures. New: district Migration panel, `/diagnosis/migration` page, `migration.json`, `migration_census` dossier block. The Evidence Agent's migration hypothesis now uses the district figure but is capped at "insufficient evidence", because 2011 mobility cannot explain a 2026 change. Weather: Open-Meteo was not reachable from the build environment, so `npm run weather` still has to be run.

## v9.13 Socio-economic backwardness
`pipeline/build/build_socioeconomic.py` builds a **backwardness index** from SECC 2011-12 rural households (SHRUG v2.2): the mean national percentile of six indicators (no education, landless, manual-labour main income, non-solid walls, no salaried member, top earner under Rs 5,000/month), needing at least 4 of 6. Bands: ≥80 most backward fifth, 60–80 backward, 40–60 middle, <40 better off. It is **our own composite, not an official classification**, rural only, 2011-12, and not part of the DCRI. 610 current districts scored, 5,768 sub-districts (blocks / mandals) scored and named from the village database. Mostly urban districts, MIXED_NOT_USED districts and districts without data are not scored. Districts formed after 2011 show the older district's figures, marked as such.
`pipeline/build/aspirational_districts.csv`: NITI Aayog's 112 Aspirational Districts (2018), as reproduced on Wikipedia (secondary source), all 112 matched to current district names; 7 have no SECC index (urban or mixed). This flag is separate from the index.
New: district panel "Socio-economic backwardness" (index, six indicators, most deprived sub-districts, Aspirational badge), national page `/diagnosis/backward`, `socioeconomic.json`.
**Not available:** village-level backwardness (needs SECC village / SHRUG shrid files, not loaded). Licence CC BY-NC-SA 4.0 (non-commercial).

## v9.14 Scheme-related coverage (state level)
Source: MoSPI's open data server (`https://mcp.mospi.gov.in`, called by `scripts/mospi_client.py`), dataset NFHS: NFHS-5 (2019-21) and NFHS-4 (2015-16), rural + urban combined. Measures: health insurance / financing scheme cover, clean cooking fuel, electricity, improved sanitation, improved drinking water, under-5 birth registration. Saved as `pipeline/build/nfhs_state_scheme_context.csv`; missing survey values (NA, *) stay empty, never zero.
**State level only**: MoSPI's NFHS has no district split, so the district page shows its state's figures, labelled as such. These are household survey estimates, not scheme beneficiary counts and not Aadhaar seeding. New: district panel "Schemes and services", national page `/diagnosis/schemes`, `schemes.json`.
**Not loaded:** MGNREGA, PM-KISAN, PMAY, PMJAY, PDS and DBT beneficiary data (district portals unreachable from the build workspace; none supplied). NFHS-4 Andhra Pradesh / Telangana and Ladakh / Jammu & Kashmir follow the 2015-16 state boundaries.

## v9.15 District-wise scheme coverage
`pipeline/build/build_nfhs_district.py` adds district-wise NFHS-5 (2019-21) and NFHS-4 (2015-16) for eight measures: health insurance / financing scheme cover, clean cooking fuel, electricity, improved sanitation, improved drinking water, under-5 birth registration, institutional births, full vaccination (12-23 months). Source: IIPS district fact sheets as digitised by SaiSiddhardhaKalla/NFHS on GitHub (`India.csv`, saved as `nfhs5_district_source.csv`) — a secondary source, not an official download.
Matching to our 781 districts: 603 exact name matches + 91 reviewed renames/spellings = **694 matched**; 87 of ours have no numbers. Districts whose area changed (Anantapur, Y.S.R., Bangalore, Ramanagara, Warangal Rural/Urban, Sikkim, Mahe, Yanam) were deliberately not matched. In states whose district list changed since 2019-21, the panel warns that a district may cover a different area than the survey did. NFHS-4 zeros are missing values in the source (133 new districts) and are dropped, never used as 0.
New: district panel shows district, state and India side by side; `/diagnosis/schemes` has District-wise / State-wise views; `schemes_district.json`.
**Pincode-wise:** no source for scheme data by pincode exists in what is loaded; nothing is shown. Assigning a district's value to its pincodes would not be pincode data, so it is not done.

## v9.16 Root-cause reports (evidence-based "why")
`src/services/rootCause.ts` builds an 11-part investigation for a district or a PIN: what happened (latest complete month against the previous month, same month last year, 3-, 6- and 12-month averages, for enrolment, biometric and demographic updates separately), population, infrastructure, migration, socioeconomic, environment, schemes, MBU and children, ranked root-cause conclusion, recommended action, evidence limitations.
Rules: hypotheses carry an evidence class (strong / moderate / weak supporting, evidence against, insufficient, data-quality concern) with the evidence behind it, never a made-up percentage; anything that cannot be tested (weather, scheme calendar, campaigns, current migration, centre capacity) is stated as not testable; "backward" is never used without its indicators and source; estimated demand is kept apart from confirmed MBU cases; falls of 80%+ are flagged as a likely data issue; TN/UP truncation is flagged first.
MBU camp rule (conditions A–D from the brief): demand signal = shortfall flag or 5–17 update rate in the lowest national quarter; access gap = 20%+ of students in large schools far from a centre, or thin centre coverage; centre info missing = condition D.
Use: ask Nidaan "why is enrolment low in Araria", "why did biometric updates fall in Deeg", "MBU camp needed in Ashoknagar", or a 6-digit PIN; or open "Why did activity change?" on any district page.

## v9.17 Weather, financial inclusion and connectivity, education
**Weather (real data):** `scripts/fetch-weather.py` was run for every district with coordinates (Open-Meteo historical archive, ERA5 reanalysis, 2021 to the last complete month; CC BY 4.0). The pipeline now adds a `weather` block to each district (last 12 months: rainfall and mean daily maximum temperature against the average of the same calendar month in earlier years) and the Evidence Agent tests the weather hypothesis with it. Months with fewer than 80% of days returned are left empty. The point is near the district's median school (726 of 781 districts have coordinates and weather; the other 55 are shown as not collected), not an area average, and reanalysis does not record floods, cyclones or road closures.
**Financial inclusion and connectivity:** `pipeline/build/build_connectivity.py` reads Census 2011 Houselisting table HH-12 (official Excel, catalog ids 9038-9073, `data/raw/census_hl12`): households with a bank account, mobile phone, computer, computer with internet, none of the listed assets; whole district and rural part. These are 2011 values, used to compare districts, not as current levels. Mapped like the other Census 2011 tables (DIRECT / PARENT_AREA / MIXED_NOT_USED); city districts that have no village crosswalk or whose crosswalk points at another district (Chennai, Mumbai, Mumbai Suburban, Kolkata, Hyderabad, New Delhi) use the 2011 district of the same name (`NAME_MATCH`). Fully urban districts have no rural part (left empty, not zero).
**Education:** NFHS-5 women's literacy, women with 10+ years of schooling and female school attendance added to the district scheme/services panel.
**Root-cause report** now uses all of these: section 5 (bank, mobile, internet against state median; education) and section 6 (rainfall and temperature in the affected month against its usual value; "well above normal" = rainfall at least 50% above and at least 100 mm, or at least 3 °C hotter or 40 °C or more).
**Not available (checked):** NITI SDG India Index is state-level only; scheme beneficiary data and pincode-level scheme data are not published in any reachable source.

## v9.18 MBU dashboard, anomaly explanation
**MBU dashboard (separate):** `/mbu` (all districts: state and condition filters, sort by students far from a centre, lowest 5–17 update rate, or most children) and `/mbu/<district>` (children 0–6 estimate, Aadhaar holders estimate with new child enrolments, 5–17 biometric update proxy with rate, percentile and year on year, centres and PIN coverage, large schools far from a centre, camp decision, monthly child-activity chart, camp-candidate schools, PIN table). Linked from every district page and the sidebar. Data: `mbu.json`, `child_mbu.camp_decision` in each dossier (one rule used by the dashboard and the root-cause report): conditions A (demand + access gap), B (demand, centres reachable), C (neither), D (no centre information), E (update rate normal but far schools: targeted camp only). Estimated demand is never presented as confirmed outstanding MBU cases.
**Anomaly card:** now says "Unusual drops (12 mo)" with the number of big-but-normal moves, plus a panel listing each month that moved 25%+ down or 50%+ up, India's move that month, the district's own normal-swing test, and why it was or was not flagged (Chittoor: Jan–Mar 2026 fell 27–31% but within normal swings; March matched India).

## v9.19 MBU maps
`/mbu`: map of all districts (dot colour = camp condition A–E, size = students in large schools far from a centre; click opens the district). `/mbu/<district>`: map of PIN activity (status colours), listed Aadhaar centres, and the largest camp-candidate schools with a dashed 5 km ring, with layer toggles. Points only: no district or PIN boundaries are loaded; schools mapped are the 8 largest far schools per district; centres shown are those with map locations. Map tiles load from OpenStreetMap (or `VITE_MAP_TILE_URL`), so the map needs internet when you run the site.

## v9.20 Ask Nidaan answers free-form questions

Before: the chat tried fixed rules first, and its AI agent only knew the centre list. Now the AI agent is asked first and has ten tools over all 781 district dossiers: `find_district`, `district_profile`, `district_section` (weather, connectivity, SECC, NFHS, migration, MBU, anomalies, forecast, pincodes...), `district_recommendations`, `rank_districts` (any numeric metric, with state/tier/MBU-condition filters), `compare_districts`, `state_summary`, `national_overview`, `list_metrics`, `pincode_district`. It can chain several tools per question (up to 10 steps).

The system prompt carries the evidence rules: every figure must come from a tool, estimates are labelled, missing is not zero, causes are graded by evidence strength, no invented confidence scores.

**It needs an AI model to run.** Put one key in `.env` (`GROQ_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY` or `ANTHROPIC_API_KEY`) or set `LLM_PROVIDER=ollama`, then `npm run dev:all`. Without it the chat falls back to the old rule-based answers and says so in each reply. Check with `npm run agent:test`. Small free models choose tools less reliably than large ones; open "How I got this" to see which tools were used.

## v9.21 Backend architecture

FastAPI + PostgreSQL/TimescaleDB + MongoDB + Redis + Celery + LangGraph, and Redux Toolkit + Axios in the frontend. See `README_BACKEND.md`.
