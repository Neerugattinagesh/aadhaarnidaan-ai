# AadhaarNidaan AI (frontend)

Home page, login, and dashboards for the Aadhaar centre network: National, State, District, Sub-district, Pincode and Centre, with maps, charts and plain-language findings computed from the centre list.

**Status:** the dashboards run on real centre data from your spreadsheet, plus 2025 biometric and demographic update counts per pincode (see "Update activity"). Login is simulated (prototype). Views that need per-centre transaction data (waiting time, rejections, anomalies, forecasts) are not shown, because the data cannot support them. The figures on the home page hero are illustrative.

## Tech stack

React 18 + TypeScript, Vite 5, Tailwind CSS 3, Recharts, Leaflet (react-leaflet). Supporting: React Router, lucide-react, exceljs (data script only).

## Run it

```powershell
cd "C:\path\to\aadhaarnidaan-ai"
npm install
npm run dev          # http://localhost:5173
npm run build        # type-check and production build into dist/
```

Demo login: any ID or email (4+ characters) with a password of 8+ characters, or the Government SSO button.

## Updating the centre data

```powershell
npm run data -- "C:\path\to\NationalWide-CentersData.xlsx"
```

You can pass several files or a folder. The script writes `public/data/manifest.json` and one file per state in `public/data/states/`, and prints a data-quality summary. Detailed lists for fixing the source are written to `data/reports/`:

| File | Contents |
|---|---|
| `rejected_rows.csv` | rows left out (duplicates, missing coordinates) and why |
| `suspect_coordinates.csv` | centres 150+ km from the rest of their district (kept; some are genuine exclaves such as Yanam and Mahe) |
| `suspect_place_names.csv` | district, sub-district or village names that look truncated or mistyped |

Expected columns: Centre Name, Station ID, Pincode, State, District, Sub District, Village/Town/City, Enrolment Type, Address, Latitude, Longitude. Station IDs in the current file are rounded (only a few hundred distinct values), so they are not shown. Export that column as text to keep them.

## Assistant that answers questions (typed or spoken)

A chat button ("Ask Nidaan") appears on every dashboard page. People can type or tap the microphone, pick a language (English, Hindi, Tamil, Telugu, Kannada, Malayalam, Marathi, Bengali, Gujarati), and the answer is shown and can be read aloud.

How it works: the browser sends the question to a small server in `server/`. The server asks an AI model, which calls tools that read your centre data (counts, rankings, nearest centre, areas without enrolment, areas without any centre). Every number in an answer comes from a tool, and "How I got this" shows which tools were used. The AI key stays on the server.

**Choose an AI service** by putting one key in `.env` (copy `.env.example`):

| Service | Cost | Set in `.env` | Notes |
|---|---|---|---|
| Groq | free plan, no card | `GROQ_API_KEY` | fast; free limits are small (a few thousand tokens per minute), so expect about one question a minute |
| Google Gemini (AI Studio) | free tier | `GEMINI_API_KEY` | free-tier prompts may be used by Google to improve its products; check the terms before using anything sensitive |
| OpenRouter | some `:free` models | `OPENROUTER_API_KEY` | free models are rate limited and change often |
| Ollama (on your PC) | free, private | `LLM_PROVIDER=ollama` | install Ollama, run `ollama pull qwen2.5:7b`; needs about 8 GB of free memory; no data leaves your computer |
| Anthropic Claude | paid | `ANTHROPIC_API_KEY` | most reliable tool use |
| Any OpenAI-compatible service | varies | `LLM_PROVIDER=custom`, `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY` | |

Free tiers change often and models are retired without much notice. If the chat says the model name is unknown, set `LLM_MODEL` to a current model from the provider's list. Small free models make more mistakes choosing tools than large ones; if answers look wrong, check "How I got this".

```powershell
npm run dev:all      # website + assistant
```

### Setting up Ollama (free, private, on your own computer)

1. Install Ollama from ollama.com/download and let it start (it runs in the background).
2. Download the model, about 4.7 GB: `ollama pull qwen2.5:7b`
3. Build the tuned version (larger memory window, steadier answers): `ollama create nidaan-qwen -f ollama/Modelfile`
4. In `.env` put `LLM_PROVIDER=ollama` and `LLM_MODEL=nidaan-qwen`, then run `npm run dev:all`.
5. The `[agent]` lines should end with `Ollama is running and "nidaan-qwen" is installed.`

Less than about 12 GB of free memory: use `qwen2.5:3b` instead (change `FROM` in `ollama/Modelfile`). It is faster but chooses tools less reliably. The first answer after a pause is slow while the model loads into memory.

Voice uses the browser's built-in speech features (Chrome or Edge recommended, on https or localhost). Chrome sends the audio to Google for recognition, so say nothing personal. A server that listens to speech on your own infrastructure is the alternative for sensitive use.

**Areas with no Aadhaar centre at all.** The centre list only contains areas that have a centre, so it cannot show the ones that have none. Give it a master list of all pincodes (or districts / sub-districts) and the assistant can compare:

```powershell
npm run areas -- "C:\path\to\pincode_master.xlsx"
```

Columns recognised: Pincode, State, District, Sub District (or Tehsil/Taluk/Block), Latitude, Longitude. Until that file is loaded, the assistant says so plainly and instead reports areas whose centres offer no enrolment.

Tests that need no API key: `npm run agent:test`.

Safety built in: Aadhaar-like 12-digit numbers are blocked before reaching the AI, 20 questions per minute per visitor, no answers about people or individual transactions (that data is not loaded). Before a public launch add real login checks to the `/api/ask` endpoint.

## Update activity (biometric and demographic, 2025)

Monthly update counts per pincode, joined to the centre list by pincode. Shown on the National, State, Pincode and Centre pages, and available to the assistant (`update_activity`, `rank_activity`).

```powershell
npm run data -- "C:\path\to\NationalWide-CentersData.xlsx"      # centres (once)
npm run census -- "C:\path\to\2011-IndiaStateDistSbDistTwnWrd-0000.xlsx"   # optional: state populations
npm run activity                                                   # reads data/raw/*.csv
```

`npm run activity` expects these in `data/raw/` (git-ignored) or via `--bio`, `--demo`, `--bio-sim`, `--demo-sim`:

| File | Treated as |
|---|---|
| `aggregated_biometric.csv`, `aggregated_demographic.csv` | real 2025 data |
| `aggregated_biometric_2026_random_values.csv`, `aggregated_demographic_2026_randomized.csv` | **random test values**; written to `public/data/activity/simulated/`, never loaded by the app or the assistant |

It writes `public/data/activity/` (manifest and one file per state), `data/reports/activity_by_pincode.csv`, `activity_by_state.csv`, and prints data-quality findings. A written analysis of the current data is in `data/reports/ANALYSIS.md`.

Things to know before quoting a number:

- The source is per **pincode**, not per centre. A centre's figure is its pincode total split evenly across the listed centres there. It is an estimate of load, labelled as such everywhere.
- Counts are updates, not enrolments. There is no district or sub-district breakdown (the files have no district column).
- Jan and Feb are empty in both files and Aug is empty in the demographic file. Kerala has almost no biometric rows and West Bengal almost no demographic rows, so those states are marked partial and left out of rankings.
- State names in the CSVs are inconsistent (`Gujrat`, `_Bihar`, `Westbengal`, ...). The pipeline uses the centre list's state for any pincode that has a centre, and the nearest numbered pincode otherwise.
- Census 2011 is used at state level only, because districts have been split since. It supports relative comparison, not current rates.

## Folder structure

```
public/assets/          home page and login artwork
public/data/            generated centre data (manifest.json, states/<CODE>.json), census.json, activity/
data/reports/           generated data-quality lists
scripts/                convert-centres.mjs, convert-areas.mjs, convert-census.mjs, build-activity.mjs, download-biometric.mjs
server/                 assistant server: data loader, tools, agent loop, tests
src/
  pages/                HomePage, LoginPage, National / State / District / SubDistrict / Pincode / Centre dashboards
  components/           home/, login/, layout/, charts/, map/, activity/, ui/
  services/             api.ts (loads the JSON), auth.ts (prototype login)
  data/                 aggregate.ts (grouping, nearest centres), activity.ts (pincode load), homeStats.ts (illustrative home figures)
  utils/                format.ts, routes.ts, findings.ts
  hooks/, context/, types/
```

## Routes

`/` home, `/login`, `/national`, `/state/UP`, `/district/UP/agra`, `/subdistrict/UP/agra/agra`, `/pincode/UP/282002`, `/centre/UP/<id>`. The menu entries without an id open the first item of the largest state.

## Before going live

1. Replace `src/services/auth.ts` with your real identity provider.
2. Set a real contact address in `src/data/homeStats.ts` and replace or remove the illustrative home figures.
3. Map tiles default to OpenStreetMap. Set `VITE_MAP_TILE_URL` and `VITE_MAP_ATTRIBUTION` to use another provider.
4. The Emblem of India and Aadhaar branding are legally protected. Confirm permission before any public or government-facing use.
5. The data.gov.in biometric download script reads `DATA_GOV_API_KEY` from `.env`. Never put API keys in `src/`.
