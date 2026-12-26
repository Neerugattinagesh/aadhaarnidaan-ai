# Centre-based analysis of Aadhaar update activity (2025)

Generated 2026-10-07 by `npm run activity`. Re-run it after changing the CSVs and these numbers will change; this file is a snapshot.

## What was analysed

| Input | Used for |
|---|---|
| `aggregated_biometric.csv`, `aggregated_demographic.csv` | Real 2025 update counts per pincode and month |
| `aggregated_*_2026_*.csv` | **Not analysed.** Their file names say random / randomized values, and their per-pincode totals track 2025 almost exactly (correlation 0.999, checked on biometric 17+), so they look like noisy copies of 2025, not 2026 activity. A 2026 file also cannot be complete while the date is still 2026. Stored apart in `public/data/activity/simulated/`, not loaded by the app or the assistant. |
| Centre list (already in the project) | 40,318 centres, joined to the activity by pincode |
| `2011-IndiaStateDistSbDistTwnWrd-0000.xlsx` | Census 2011 state populations (`public/data/census.json`) |

## Method limits that apply to every number below

- The activity files are per **pincode**, not per centre. "Per centre" means the pincode total divided evenly by the listed centres in it. It shows which areas are stretched, not what any one centre processed.
- They count **updates** (biometric and demographic), not enrolments, waiting times or rejections.
- Census 2011 is used at **state** level only. Districts have been split and renamed since 2011, so district populations would not line up with today's centre districts. Andhra Pradesh+Telangana and Jammu & Kashmir+Ladakh share one combined 2011 figure.
- Jan and Feb are empty in both files (and Aug in the demographic file). These are gaps, not zero demand.
- Kerala has almost no biometric rows and West Bengal almost no demographic rows, so their totals are partial. They are left out of state comparisons.
- 811 pincodes without a centre had a CSV state label that disagreed with their neighbouring pincodes (for example Telangana pincodes filed under Andhra Pradesh in the biometric file). Their state was set from the nearest pincode that has a centre (99.7% right when tested on pincodes with known state).

## Findings

**Scale.** 68,692,593 biometric and 40,494,618 demographic updates across 19,876 pincodes. The busiest 10% of pincodes hold 42% of all updates.

**1. Updates in pincodes with no listed centre.** 6,644 pincodes (33% of those with activity) have updates but no centre listed in the same pincode. They account for 13,616,641 updates, 12.5% of the total. Most are probably served by a centre in a neighbouring pincode, and the data cannot say which, so this is a list to check, not proof of no access. Highest shares of updates in such pincodes: Goa (45.2%), Andaman and Nicobar Islands (38.9%), Meghalaya (37.1%), Odisha (34.4%), Himachal Pradesh (29.8%), Arunachal Pradesh (27.7%). Largest by count: Tamil Nadu (911), West Bengal (497), Karnataka (468), Odisha (468).

**2. Biometric demand where no listed centre offers biometrics.** 1,942 pincodes record biometric updates but all their listed centres are "Demographic update only". Together that is 5,539,093 biometric updates (8.1% of all). Most pincodes: Karnataka (381), Uttar Pradesh (319), West Bengal (301), Bihar (203). Either people travel for these, or the centre list's service level is out of date. Worth checking with the operators.

**3. Highest estimated load per centre.** The top 5% of pincodes with a centre are at or above 7,841 updates per centre; 662 pincodes meet it. Delhi 110045 is highest at 51,219 for one listed centre (demographic-only, yet 23,033 biometric updates). By state, most such pincodes: Madhya Pradesh (91), Rajasthan (77), Maharashtra (55), Chhattisgarh (49), Jharkhand (36). States with the highest average per centre (comparable states only): Delhi (6,391), Rajasthan (6,266), Chhattisgarh (4,799), Madhya Pradesh (4,790), Jharkhand (4,285).

**4. Updates relative to population (Census 2011).** Per 1,000 people (2011): highest Manipur (227), Chhattisgarh (183), Mizoram (172), Delhi (153), Lakshadweep (136); lowest Assam (68), Meghalaya (70), Karnataka (74), Gujarat (81), Odisha (82). Because 2011 populations are out of date, read this as a ranking, not a rate.

**5. Very low load.** Only 193 pincodes with a centre (413 centres) average under 100 updates per centre. Low counts can mean little demand or centres that were not active in the file; the data cannot separate the two.

## Files

- `data/reports/activity_by_pincode.csv`: every pincode, its centre counts, 2025 totals, estimated per-centre load and flag
- `data/reports/activity_by_state.csv`: state summary including per-1,000-people figures
- `public/data/activity/manifest.json` and `<STATE>.json`: what the dashboards read
