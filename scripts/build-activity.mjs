#!/usr/bin/env node
/**
 * Builds the "activity" data: monthly Aadhaar biometric and demographic update counts per pincode,
 * joined to the centre list by pincode.
 *
 *   npm run activity
 *   npm run activity -- --bio a.csv --demo b.csv --bio-sim c.csv --demo-sim d.csv
 *
 * Defaults read data/raw/ (git-ignored):
 *   aggregated_biometric.csv                  real 2025 biometric updates, per pincode and month
 *   aggregated_demographic.csv                real 2025 demographic updates, per pincode and month
 *   aggregated_biometric_2026_random_values.csv    SIMULATED 2026 values (random). Kept apart, never mixed with real data.
 *   aggregated_demographic_2026_randomized.csv     SIMULATED 2026 values (random). Kept apart, never mixed with real data.
 *
 * Needs public/data (run `npm run data` first). If public/data/census.json exists (see `npm run census`),
 * per-1,000-population figures are added at state level.
 *
 * Writes:
 *   public/data/activity/manifest.json     national totals, per-state summary, data-quality notes
 *   public/data/activity/<CODE>.json       one record per pincode, grouped by state (real 2025 data only)
 *   public/data/activity/simulated/<CODE>.json   the random 2026 values, kept apart on purpose; the app does not load them
 *   data/reports/activity_by_pincode.csv   one row per pincode with centre counts and flags
 *   data/reports/activity_by_state.csv     one row per state
 *
 * IMPORTANT: the source files are per PINCODE, not per centre. A centre's figure is the pincode total divided
 * by the number of centres in that pincode (an even split). That is an estimate of load, not a count.
 */
import fs from 'node:fs';
import path from 'node:path';
import { STATE_CODES } from './lib/common.mjs';

const argv = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : dflt;
};
const FILES = {
  bio: path.resolve(opt('bio', 'data/raw/aggregated_biometric.csv')),
  demo: path.resolve(opt('demo', 'data/raw/aggregated_demographic.csv')),
  bioSim: path.resolve(opt('bio-sim', 'data/raw/aggregated_biometric_2026_random_values.csv')),
  demoSim: path.resolve(opt('demo-sim', 'data/raw/aggregated_demographic_2026_randomized.csv')),
};
const DATA = path.resolve(opt('data', 'public/data'));
const OUT = path.join(DATA, 'activity');
const REPORTS = path.resolve('data/reports');

for (const [k, f] of Object.entries(FILES)) {
  if (!fs.existsSync(f)) {
    if (k === 'bio' || k === 'demo') {
      console.error(`Missing ${f}\nPut the CSV there, or pass --${k === 'bio' ? 'bio' : 'demo'} <file>.`);
      process.exit(1);
    }
    FILES[k] = null; // the simulated files are optional
  }
}
if (!fs.existsSync(path.join(DATA, 'manifest.json'))) {
  console.error('public/data/manifest.json not found. Run `npm run data -- <centres.xlsx>` first.');
  process.exit(1);
}

/* ---------- state names in the CSVs are messy ("Gujrat", "_Bihar", "Westbengal", "Andaman and Nickobar") ---------- */
const squash = (s) => String(s ?? '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z]/g, '');
const STATE_BY_KEY = new Map(Object.entries(STATE_CODES).map(([k, v]) => [squash(k), v]));
const ALIASES = { gujrat: 'GJ', andamanandnicobar: 'AN', andamanandnickobar: 'AN', westbengal: 'WB', tamilnadu: 'TN', madhyapradesh: 'MP' };
for (const [k, v] of Object.entries(ALIASES)) STATE_BY_KEY.set(k, v);
const stateCodeOf = (label) => STATE_BY_KEY.get(squash(label)) ?? null;

/* ---------- centres ---------- */
const manifest = JSON.parse(fs.readFileSync(path.join(DATA, 'manifest.json'), 'utf8'));
const stateName = new Map(manifest.states.map((s) => [s.code, s.name]));
const centresByPin = new Map(); // pin -> { code, n, enrol, demoOnly }
for (const s of manifest.states) {
  const sd = JSON.parse(fs.readFileSync(path.join(DATA, 'states', `${s.code}.json`), 'utf8'));
  for (const c of sd.centres) {
    const e = centresByPin.get(c.pin) ?? centresByPin.set(c.pin, { code: s.code, n: 0, enrol: 0, demoOnly: 0 }).get(c.pin);
    e.n++;
    if (c.type.startsWith('Enrolment')) e.enrol++;
    else e.demoOnly++;
  }
}

/* ---------- read the CSVs ---------- */
function readCsv(file, kind) {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  const head = lines[0].split(',');
  const col = (name) => head.indexOf(name);
  const iState = col('state'), iPin = col('pincode'), iYear = col('year'), iMonth = col('month');
  const iA = head.findIndex((h) => /_age_5_17$/.test(h));
  const iB = head.findIndex((h) => /_age_17_$/.test(h));
  if ([iState, iPin, iYear, iMonth, iA, iB].some((i) => i < 0)) throw new Error(`${path.basename(file)}: unexpected columns: ${lines[0]}`);
  const rows = [];
  let bad = 0;
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i]) continue;
    const p = lines[i].split(',');
    const pin = String(Math.trunc(Number(p[iPin])));
    const month = Number(p[iMonth]);
    const a = Number(p[iA]), b = Number(p[iB]);
    if (!/^\d{6}$/.test(pin) || !(month >= 1 && month <= 12) || !Number.isFinite(a) || !Number.isFinite(b)) { bad++; continue; }
    rows.push({ kind, label: p[iState], pin, year: Number(p[iYear]), month, a: Math.round(a), b: Math.round(b) });
  }
  return { rows, bad };
}

/** Per pincode: { labels: Map(label -> rows), real: {bio:[12], demo:[12], bio517, bio17, demo517, demo17}, sim: {...} } */
const pins = new Map();
const quality = { badRows: 0, labelFixes: {}, pinsWithMixedStateLabels: 0, unmappedLabels: [] };
const blank = () => ({ b: Array(12).fill(0), d: Array(12).fill(0), b5: 0, b17: 0, d5: 0, d17: 0 });

function ingest(file, kind, sim) {
  if (!file) return;
  const { rows, bad } = readCsv(file, kind);
  quality.badRows += bad;
  for (const r of rows) {
    const e = pins.get(r.pin) ?? pins.set(r.pin, { labels: new Map(), real: blank(), sim: blank() }).get(r.pin);
    const t = sim ? e.sim : e.real;
    const k = kind === 'bio' ? 'b' : 'd';
    t[k][r.month - 1] += r.a + r.b;
    t[kind === 'bio' ? 'b5' : 'd5'] += r.a;
    t[kind === 'bio' ? 'b17' : 'd17'] += r.b;
    e.labels.set(r.label, (e.labels.get(r.label) ?? 0) + 1);
  }
  console.log(`  ${path.basename(file)}: ${rows.length.toLocaleString()} rows${bad ? `, ${bad} unreadable` : ''}`);
}
console.log('Reading CSVs');
ingest(FILES.bio, 'bio', false);
ingest(FILES.demo, 'demo', false);
ingest(FILES.bioSim, 'bio', true);
ingest(FILES.demoSim, 'demo', true);

/* ---------- decide each pincode's state: the centre list wins, else the most common cleaned label ---------- */
const unmapped = new Map();
// Pincodes are numbered by region, so the nearest numbered pincode that has a centre is a good guide to a pincode's state
// (99.7% right when tested on pincodes whose state is known). It fixes labels such as Telangana pincodes filed under Andhra Pradesh.
const known = [...centresByPin].map(([pin, c]) => [Number(pin), c.code]).sort((a, b) => a[0] - b[0]);
const nearestKnown = (pin) => {
  const n = Number(pin);
  let lo = 0, hi = known.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (known[mid][0] < n) lo = mid + 1; else hi = mid; }
  const cands = [known[lo], known[lo - 1]].filter(Boolean).filter((k) => String(k[0]).slice(0, 3) === pin.slice(0, 3));
  return cands.sort((a, b) => Math.abs(a[0] - n) - Math.abs(b[0] - n))[0]?.[1] ?? null;
};
quality.statesReassignedByNeighbour = 0;
for (const [pin, e] of pins) {
  const c = centresByPin.get(pin);
  if (c) { e.code = c.code; }
  else {
    const votes = new Map();
    for (const [label, n] of e.labels) {
      const code = stateCodeOf(label);
      if (code) votes.set(code, (votes.get(code) ?? 0) + n);
      else unmapped.set(label, (unmapped.get(label) ?? 0) + 1);
    }
    const byLabel = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const byNeighbour = nearestKnown(pin);
    e.code = byNeighbour ?? byLabel;
    if (byNeighbour && byLabel && byNeighbour !== byLabel) quality.statesReassignedByNeighbour++;
  }
  const codes = new Set([...e.labels.keys()].map(stateCodeOf));
  if (codes.size > 1) quality.pinsWithMixedStateLabels++;
}
quality.unmappedLabels = [...unmapped].map(([label, n]) => ({ label, pincodes: n }));
const labelFixes = new Set();
for (const e of pins.values()) for (const l of e.labels.keys()) { const c = stateCodeOf(l); if (c && squash(l) !== squash(stateName.get(c))) labelFixes.add(l); }
quality.labelFixes = [...labelFixes].sort();
const stateless = [...pins].filter(([, e]) => !e.code);
if (stateless.length) console.warn(`  ${stateless.length} pincodes have no usable state and are left out of state files`);

/* ---------- months with no data (the files list all 12 months, but some are all zero) ---------- */
const sum = (a) => a.reduce((x, y) => x + y, 0);
const monthly = (key, which) => {
  const t = Array(12).fill(0);
  for (const e of pins.values()) e[which][key].forEach((v, i) => (t[i] += v));
  return t;
};
const natBio = monthly('b', 'real'), natDemo = monthly('d', 'real');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const emptyMonths = (arr) => arr.map((v, i) => (v === 0 ? MONTHS[i] : null)).filter(Boolean);
quality.emptyMonths = { biometric: emptyMonths(natBio), demographic: emptyMonths(natDemo) };

/* ---------- national load threshold: top 5% busiest pincodes per centre ---------- */
const loads = [];
for (const [pin, e] of pins) {
  const c = centresByPin.get(pin);
  if (c) loads.push((sum(e.real.b) + sum(e.real.d)) / c.n);
}
loads.sort((a, b) => a - b);
const q = (p) => loads[Math.min(loads.length - 1, Math.floor(p * loads.length))] ?? 0;
const HIGH_LOAD = Math.round(q(0.95));

/* ---------- write per-state files and report rows ---------- */
fs.mkdirSync(path.join(OUT, 'simulated'), { recursive: true });
fs.mkdirSync(REPORTS, { recursive: true });
const byState = new Map();
for (const [pin, e] of pins) if (e.code) (byState.get(e.code) ?? byState.set(e.code, []).get(e.code)).push([pin, e]);

const census = fs.existsSync(path.join(DATA, 'census.json')) ? JSON.parse(fs.readFileSync(path.join(DATA, 'census.json'), 'utf8')) : null;
const csvCell = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
const pinReport = [['pincode', 'state', 'centres', 'enrolment_centres', 'demographic_only_centres', 'biometric_2025', 'demographic_2025', 'total_2025', 'estimated_per_centre', 'flag']];
const summaries = [];
const pinsByKind = {};
for (const [, e] of pins) if (e.code) { const k = pinsByKind[e.code] ?? (pinsByKind[e.code] = { bio: 0, demo: 0 }); if (sum(e.real.b) > 0) k.bio++; if (sum(e.real.d) > 0) k.demo++; }

for (const s of manifest.states) {
  const list = (byState.get(s.code) ?? []).sort((a, b) => Number(a[0]) - Number(b[0]));
  const records = [];
  const simRecords = [];
  let bio = 0, demo = 0, noCentre = 0, noCentreVol = 0, withCentre = 0, noBioCapable = 0, noBioCapableVol = 0, high = 0;
  for (const [pin, e] of list) {
    const c = centresByPin.get(pin);
    const b = sum(e.real.b), d = sum(e.real.d);
    bio += b; demo += d;
    let flag = '';
    if (!c) { flag = 'no_centre_in_pincode'; noCentre++; noCentreVol += b + d; }
    else {
      withCentre++;
      if (c.enrol === 0 && b > 0) { flag = 'biometric_demand_but_only_demographic_centres'; noBioCapable++; noBioCapableVol += b; }
      else if ((b + d) / c.n >= HIGH_LOAD) { flag = 'high_load_per_centre'; high++; }
    }
    const rec = { pin, b5: e.real.b5, b17: e.real.b17, d5: e.real.d5, d17: e.real.d17, mb: e.real.b, md: e.real.d };
    records.push(rec);
    if (FILES.bioSim || FILES.demoSim) simRecords.push({ pin, mb: e.sim.b, md: e.sim.d });
    pinReport.push([pin, s.name, c?.n ?? 0, c?.enrol ?? 0, c?.demoOnly ?? 0, b, d, b + d, c ? Math.round((b + d) / c.n) : '', flag]);
  }
  fs.writeFileSync(path.join(OUT, `${s.code}.json`), JSON.stringify({ code: s.code, name: s.name, pincodes: records }));
  if (simRecords.length) {
    fs.writeFileSync(path.join(OUT, 'simulated', `${s.code}.json`), JSON.stringify({
      SIMULATED: true, year: 2026, warning: 'Random values supplied for testing. Not real activity. Never show as fact.', code: s.code, pincodes: simRecords,
    }));
  }
  const pop = census?.states?.[s.code]?.population2011 ?? null;
  summaries.push({
    code: s.code, name: s.name, centres: s.centres, activePincodes: list.length, pincodesWithCentre: withCentre,
    pincodesWithoutCentre: noCentre, volumeWithoutCentre: noCentreVol, shareOfVolumeWithoutCentre: bio + demo ? Math.round((noCentreVol / (bio + demo)) * 1000) / 10 : 0,
    pincodesBiometricDemandButNoEnrolmentCentre: noBioCapable, biometricInThosePincodes: noBioCapableVol,
    highLoadPincodes: high, biometric: bio, demographic: demo, total: bio + demo,
    updatesPerCentre: s.centres ? Math.round((bio + demo) / s.centres) : 0,
    population2011: pop, updatesPer1000People2011: pop ? Math.round(((bio + demo) / pop) * 10000) / 10 : null,
    centresPerLakhPeople2011: pop ? Math.round((s.centres / pop) * 1e7) / 100 : null,
    perCapitaBasis: pop ? 'state' : null,
    // A state whose pincodes are almost all missing from one source file cannot be compared on totals.
    biometricMissing: (pinsByKind[s.code]?.bio ?? 0) < 0.1 * (pinsByKind[s.code]?.demo ?? 0),
    demographicMissing: (pinsByKind[s.code]?.demo ?? 0) < 0.1 * (pinsByKind[s.code]?.bio ?? 0),
  });
}
// States that were one state in 2011 (Andhra Pradesh + Telangana, J&K + Ladakh): compute per-capita for the pair.
for (const g of Object.values(census?.groups ?? {})) {
  if (g.members.length < 2) continue;
  const m = summaries.filter((s) => g.members.includes(s.code));
  const tot = sum(m.map((s) => s.total)), cen = sum(m.map((s) => s.centres));
  for (const s of m) {
    s.population2011 = g.population2011;
    s.updatesPer1000People2011 = Math.round((tot / g.population2011) * 10000) / 10;
    s.centresPerLakhPeople2011 = Math.round((cen / g.population2011) * 1e7) / 100;
    s.perCapitaBasis = `combined: ${g.label}`;
  }
}
fs.writeFileSync(path.join(REPORTS, 'activity_by_pincode.csv'), pinReport.map((r) => r.map(csvCell).join(',')).join('\n') + '\n');
const stateCols = Object.keys(summaries[0]);
fs.writeFileSync(path.join(REPORTS, 'activity_by_state.csv'), [stateCols.join(','), ...summaries.map((r) => stateCols.map((k) => csvCell(r[k] ?? '')).join(','))].join('\n') + '\n');

const totalBio = sum(summaries.map((s) => s.biometric)), totalDemo = sum(summaries.map((s) => s.demographic));
const out = {
  generatedAt: new Date().toISOString(),
  year: 2025,
  months: MONTHS,
  unit: 'updates (people-records) per pincode per month, from the aggregated CSVs',
  perCentreNote: 'Source data is per pincode. Per-centre numbers divide the pincode total evenly across its listed centres; they are estimates, not counted transactions.',
  simulated: {
    present: Boolean(FILES.bioSim || FILES.demoSim),
    year: 2026,
    note: 'The 2026 files are labelled as random / randomized values. They are stored apart in activity/simulated/ and must not be presented as real activity.',
    totals: {
      biometric: Math.round(sum([...pins.values()].map((e) => sum(e.sim.b)))),
      demographic: Math.round(sum([...pins.values()].map((e) => sum(e.sim.d)))),
    },
  },
  highLoadThresholdPerCentre: HIGH_LOAD,
  totals: {
    biometric: totalBio, demographic: totalDemo, activePincodes: summaries.reduce((a, s) => a + s.activePincodes, 0),
    pincodesWithoutCentre: summaries.reduce((a, s) => a + s.pincodesWithoutCentre, 0),
    volumeInPincodesWithoutCentre: summaries.reduce((a, s) => a + s.volumeWithoutCentre, 0),
  },
  monthly: { biometric: natBio, demographic: natDemo },
  states: summaries.sort((a, b) => b.total - a.total),
  quality: { ...quality, statesWithMissingSourceData: summaries.filter((x) => x.biometricMissing || x.demographicMissing).map((x) => ({ code: x.code, name: x.name, missing: x.biometricMissing ? 'biometric' : 'demographic' })), stateLabelsCorrected: quality.labelFixes.length, censusLoaded: Boolean(census) },
};
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(out));

console.log(`\nWrote ${path.relative('.', OUT)}/ (${summaries.length} state files + manifest.json) and 2 reports in data/reports/`);
console.log(`Real 2025 totals: biometric ${totalBio.toLocaleString()}, demographic ${totalDemo.toLocaleString()}`);
console.log(`Pincodes with activity: ${out.totals.activePincodes.toLocaleString()}; without any listed centre: ${out.totals.pincodesWithoutCentre.toLocaleString()}`);
console.log(`Months with no data at all: biometric ${quality.emptyMonths.biometric.join(', ') || 'none'}; demographic ${quality.emptyMonths.demographic.join(', ') || 'none'}`);
console.log(`Pincodes whose state was fixed from neighbouring pincodes: ${quality.statesReassignedByNeighbour}`);
console.log(`State labels corrected: ${quality.labelFixes.length}${quality.unmappedLabels.length ? `; UNMAPPED: ${JSON.stringify(quality.unmappedLabels)}` : ''}`);
