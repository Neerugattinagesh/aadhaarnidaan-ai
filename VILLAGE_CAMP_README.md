# Village Camp Planner

Search any village. The app finds its PIN and decides, **village by village**, whether an Aadhaar camp should be arranged there. Every reason is shown with the data behind it.

## Install (one time)

Unzip into the `aadhaarnidaan-ai` folder (next to `package.json`), allowing it to replace files. Then, in PowerShell:

```powershell
python apply_village_patch.py                 # edits search, routes, menu and the root-cause report (keeps .bak copies)
pip install pandas numpy scipy                # only if the next step complains
python pipeline/build/build_villages.py       # builds public/data/villages (about 2 minutes)
npm run dev
```

Then open http://localhost:5173/village, or type a village name in the top search box.

`build_villages.py` needs `data/external/india_post_pincode_directory.csv`. If it is missing, download
https://raw.githubusercontent.com/dropdevrahul/pincodes-india/main/pincode.csv (a copy of data.gov.in's All India Pincode Directory) and save it under that name.

## How the decision is made

**Access score** (can the village reach a centre?)
| Signal | Points |
|---|---|
| Nearest centre doing new enrolments 15 km or more away | +2 |
| 8–15 km | +1 |
| under 5 km | −2 |
| No listed centre of any type within 5 km | +1 |
| 2 or more centres within 5 km | −1 |
| PIN has no listed centre | +1 |

**Need score** (is there evidence of demand?)
| Signal | Points |
|---|---|
| 1,000+ students in the PIN's large schools 5 km+ from a centre (300+ → +1) | +2 |
| PIN activity fell 25%+ against its 3-month average and the PIN has no centre | +1 |
| District 5–17 biometric update rate in the lowest quarter of districts | +1 |
| District in the two most deprived SECC groups, or Aspirational | +1 |

**Decision:** access ≥ 2 and need ≥ 1 → *Arrange a camp*. Access ≥ 2 alone, or need ≥ 2 with access 0–1 → *Camp worth considering*. Centre close (access ≤ −1) → *No camp* (or an *awareness drive* when need ≥ 2). No location → *Cannot decide*.

All thresholds are in `RULES` at the top of `src/services/villageCamp.ts`.

## Limits

- Distances are straight lines from India Post's location for the post office. About 1 in 5 locations are shared with another office or missing; those are marked *approximate* on the page.
- Village population, unenrolled residents, and centre opening hours or capacity are not in the data.
- Aadhaar activity is counted per PIN, so villages in the same PIN share the same activity figures.

## Also fixed

The district root-cause report said, for example, "1 of 3 active PINs have a centre" for Namchi. Namchi actually has 11 PINs with Aadhaar activity. The "3" came from a different count, the PINs that appear in the centre list. The report and its "additional centres" recommendation now use the real PIN count (1 of 11 for Namchi; 670 districts were affected).
