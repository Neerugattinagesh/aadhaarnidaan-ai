#!/usr/bin/env node
/**
 * Converts Aadhaar centres spreadsheets (.xlsx or .csv) into JSON files the app can load.
 *
 *   npm run data -- "C:\path\to\Aadhaar_Centres.xlsx" ["C:\path\to\more.xlsx" ...]
 *   npm run data -- "C:\path\to\folder-of-files"
 *
 * Output (public/data/):
 *   manifest.json        national totals, per-state summary, data-quality report
 *   states/<CODE>.json   all centres of one state (loaded on demand by the dashboards)
 *
 * Expected columns (case and spacing are ignored):
 *   Centre Name, Station ID, Pincode, State, District, Sub District, Village/Town/City,
 *   Enrolment Type, Address, Latitude, Longitude
 */
import fs from 'node:fs';
import path from 'node:path';
import { STATE_CODES, clean, key, tidy, normaliseState, cellValue, readRowValues } from './lib/common.mjs';

const argv = process.argv.slice(2);
const outIdx = argv.indexOf('--out');
const outDir = path.resolve(outIdx >= 0 ? argv[outIdx + 1] : 'public/data');
const inputs = argv
  .filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--out')
  .flatMap((a) =>
    fs.existsSync(a) && fs.statSync(a).isDirectory()
      ? fs.readdirSync(a).filter((f) => /\.(xlsx|csv)$/i.test(f) && !f.startsWith('~$')).map((f) => path.join(a, f))
      : [a],
  );

if (inputs.length === 0 || inputs.some((f) => !fs.existsSync(f))) {
  console.error('Usage: npm run data -- <file.xlsx|file.csv|folder> [more files...] [--out public/data]');
  process.exit(1);
}

/* ---------- helpers ---------- */

const TYPE_FULL = 'Enrolment (excl. 18+) + updates';
const TYPE_ALL = 'Enrolment (all ages) + updates';
const TYPE_DEMO = 'Demographic update only';

const operatorOf = (centreName) =>
  clean(centreName).replace(/\s*-?\s*aadhaar\s+(seva\s+)?cent(re|er)\s*$/i, '').replace(/\s*-\s*$/, '') || 'Unknown';

const typeOf = (raw) => {
  const r = clean(raw);
  if (/only\s+demographic/i.test(r)) return TYPE_DEMO;
  if (/all\s+enrol+ment/i.test(r) && /excluding\s*18/i.test(r)) return TYPE_FULL;
  if (/all\s+enrol+ment/i.test(r) && /including\s*18/i.test(r)) return TYPE_ALL;
  if (/all\s+enrol+ment/i.test(r)) return TYPE_FULL;
  return r || 'Not specified';
};

const fnv = (str) => {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
};

const COLS = {
  centrename: 'centreName', stationid: 'stationId', pincode: 'pincode', state: 'state', district: 'district',
  subdistrict: 'subDistrict', villagetowncity: 'village', enrolmenttype: 'enrolmentType', address: 'address',
  latitude: 'lat', longitude: 'lng',
};
const REQUIRED = ['pincode', 'state', 'district', 'lat', 'lng'];

/* ---------- read ---------- */

let skippedHeaders = 0;
let repairedShifted = 0;

async function readRows(file) {
  const rows = [];
  let header = null;
  const take = (values) => {
    if (!header) {
      header = values.map((h) => COLS[key(h)] ?? null);
      const missing = REQUIRED.filter((r) => !header.includes(r));
      if (missing.length) {
        console.error(`Missing required column(s): ${missing.join(', ')}\nFound: ${values.map(cellValue).join(' | ')}`);
        process.exit(1);
      }
      return;
    }
    let vals = values.map(cellValue);
    // A header row repeated in the middle of the data (e.g. from pasted sheets): skip it.
    if (vals.some((v) => key(v) === 'pincode')) {
      skippedHeaders++;
      return;
    }
    // Rows shifted one column to the left: the centre name is missing, so the row starts with the
    // Station ID (a long number) and the last cell is empty. Shift it back and mark the name unknown.
    const first = clean(vals[0]);
    const last = vals[header.length - 1];
    if (header[0] === 'centreName' && /^\d{9,}$/.test(first) && (last === '' || last == null)) {
      vals = ['', ...vals.slice(0, header.length - 1)];
      repairedShifted++;
    }
    const o = {};
    header.forEach((h, i) => {
      if (h) o[h] = vals[i];
    });
    rows.push(o);
  };

  await readRowValues(file, take);
  return rows;
}

/* ---------- build ---------- */

const rows = [];
for (const f of inputs) {
  const part = await readRows(f);
  console.log(`${path.basename(f)}: ${part.length} rows`);
  rows.push(...part);
}
const quality = {
  rowsRead: rows.length, kept: 0, droppedMissingCoords: 0, droppedOutsideIndia: 0,
  droppedMissingPlace: 0, droppedDuplicates: 0, swappedLatLng: 0, repairedShiftedRows: 0,
  repeatedHeaderRows: 0, suspectCoordinates: 0, suspectPlaceNames: 0, unmappedStates: [],
};
const inIndia = (lat, lng) => lat >= 6 && lat <= 37.6 && lng >= 67 && lng <= 98;

quality.repairedShiftedRows = repairedShifted;
quality.repeatedHeaderRows = skippedHeaders;
const rejected = [];
const reject = (reason, r) => rejected.push({ reason, centre: clean(r.centreName), pincode: clean(r.pincode), state: clean(r.state), district: clean(r.district), lat: clean(r.lat), lng: clean(r.lng) });

const byState = new Map();
const seen = new Set();
const usedIds = new Set();
const unmapped = new Set();

for (const r of rows) {
  let lat = Number(r.lat);
  let lng = Number(r.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
    quality.droppedMissingCoords++;
    reject('missing or invalid coordinates', r);
    continue;
  }
  if (!inIndia(lat, lng) && inIndia(lng, lat)) {
    [lat, lng] = [lng, lat];
    quality.swappedLatLng++;
  }
  if (!inIndia(lat, lng)) {
    quality.droppedOutsideIndia++;
    reject('coordinates outside India', r);
    continue;
  }
  const st = normaliseState(r.state);
  const district = tidy(r.district);
  const pin = String(r.pincode ?? '').replace(/\D/g, '').padStart(6, '0').slice(-6);
  if (!st.name || !district || !/^\d{6}$/.test(pin)) {
    quality.droppedMissingPlace++;
    reject('missing state, district or valid 6-digit pincode', r);
    continue;
  }
  let code = st.code;
  if (!code) {
    code = st.name.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || 'XX';
    unmapped.add(st.name);
  }

  const operator = operatorOf(r.centreName);
  const lat6 = Math.round(lat * 1e6) / 1e6;
  const lng6 = Math.round(lng * 1e6) / 1e6;
  const dupKey = `${operator}|${pin}|${lat6}|${lng6}`;
  if (seen.has(dupKey)) {
    quality.droppedDuplicates++;
    reject('duplicate row (same operator, pincode and coordinates)', r);
    continue;
  }
  seen.add(dupKey);

  let id = `${pin}-${fnv(`${operator}|${clean(r.village)}|${lat6}|${lng6}`)}`;
  for (let n = 2; usedIds.has(id); n++) id = `${id.replace(/-\d+$/, '')}-${n}`;
  usedIds.add(id);

  const centre = {
    id,
    operator,
    stationId: clean(r.stationId),
    pin,
    district,
    subDistrict: tidy(r.subDistrict) || district,
    village: tidy(r.village) || tidy(r.subDistrict) || district,
    type: typeOf(r.enrolmentType),
    address: clean(r.address),
    lat: lat6,
    lng: lng6,
  };
  if (!byState.has(code)) byState.set(code, { code, name: st.name, centres: [] });
  byState.get(code).centres.push(centre);
  quality.kept++;
}
quality.unmappedStates = [...unmapped];

// Station IDs are only useful if they are actually distinct. Long numbers pasted into Excel
// often get rounded (e.g. 1220000000000), which makes them useless as identifiers.
const allCentres = [...byState.values()].flatMap((s) => s.centres);
const stationIds = new Set(allCentres.map((c) => c.stationId).filter(Boolean));
const stationIdReliable = allCentres.length > 0 && stationIds.size >= allCentres.length * 0.9;
if (!stationIdReliable) for (const c of allCentres) delete c.stationId;

/* ---------- aggregate and write ---------- */

const tally = (items, fn) => {
  const m = new Map();
  for (const it of items) m.set(fn(it), (m.get(fn(it)) ?? 0) + 1);
  return [...m].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
};
const uniq = (items, fn) => new Set(items.map(fn)).size;

fs.rmSync(path.join(outDir, 'states'), { recursive: true, force: true });
fs.mkdirSync(path.join(outDir, 'states'), { recursive: true });

const states = [];
for (const s of byState.values()) {
  s.centres.sort((a, b) =>
    a.district.localeCompare(b.district) || a.subDistrict.localeCompare(b.subDistrict) ||
    a.pin.localeCompare(b.pin) || a.village.localeCompare(b.village));
  fs.writeFileSync(path.join(outDir, 'states', `${s.code}.json`), JSON.stringify({ code: s.code, name: s.name, centres: s.centres }));
  const c = s.centres;
  states.push({
    code: s.code,
    name: s.name,
    centres: c.length,
    districts: uniq(c, (x) => x.district),
    subDistricts: uniq(c, (x) => `${x.district}|${x.subDistrict}`),
    pincodes: uniq(c, (x) => x.pin),
    villages: uniq(c, (x) => `${x.district}|${x.subDistrict}|${x.village}`),
    lat: Math.round((c.reduce((a, x) => a + x.lat, 0) / c.length) * 1e4) / 1e4,
    lng: Math.round((c.reduce((a, x) => a + x.lng, 0) / c.length) * 1e4) / 1e4,
    byType: Object.fromEntries(tally(c, (x) => x.type).map((t) => [t.name, t.value])),
  });
}
states.sort((a, b) => b.centres - a.centres);

const typeDescriptions = {};
const keptTypes = new Set(allCentres.map((c) => c.type));
for (const r of rows) {
  const label = typeOf(r.enrolmentType);
  if (keptTypes.has(label)) typeDescriptions[label] ??= clean(r.enrolmentType);
}

const manifest = {
  generatedAt: new Date().toISOString(),
  source: inputs.map((f) => path.basename(f)).join(', '),
  stationIdReliable,
  totals: {
    centres: allCentres.length,
    states: states.length,
    districts: uniq(allCentres, (x) => `${x.pin.slice(0, 2)}|${x.district}`) && states.reduce((a, s) => a + s.districts, 0),
    subDistricts: states.reduce((a, s) => a + s.subDistricts, 0),
    pincodes: uniq(allCentres, (x) => x.pin),
  },
  states,
  operators: tally(allCentres, (x) => x.operator).slice(0, 12),
  types: tally(allCentres, (x) => x.type),
  typeDescriptions,
  quality,
};
fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest));

/* ---------- suspect coordinates ---------- */
const median = (a) => { const b = [...a].sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; };
const kmBetween = (a, b, c, d) => Math.hypot((a - c) * 111, (b - d) * 111 * Math.cos(((a + c) / 2) * Math.PI / 180));
const suspects = [];
for (const s of byState.values()) {
  const byDistrict = new Map();
  for (const c of s.centres) (byDistrict.get(c.district) ?? byDistrict.set(c.district, []).get(c.district)).push(c);
  for (const [district, list] of byDistrict) {
    if (list.length < 5) continue;
    const mLat = median(list.map((c) => c.lat));
    const mLng = median(list.map((c) => c.lng));
    for (const c of list) {
      const km = kmBetween(c.lat, c.lng, mLat, mLng);
      if (km > 150) suspects.push({ state: s.name, district, pincode: c.pin, centre: c.operator, village: c.village, lat: c.lat, lng: c.lng, kmFromDistrictMedian: Math.round(km) });
    }
  }
}
quality.suspectCoordinates = suspects.length;

// Place names that look like typos or truncations (2 characters or fewer, or placeholders).
const suspectNames = [];
for (const s of byState.values()) {
  for (const c of s.centres) {
    for (const [field, value] of [['district', c.district], ['subDistrict', c.subDistrict], ['village', c.village]]) {
      if (value.replace(/[^A-Za-z]/g, '').length <= 2 || /^(na|n\/a|null|none|nil|-+)$/i.test(value)) {
        suspectNames.push({ state: s.name, district: c.district, subDistrict: c.subDistrict, village: c.village, pincode: c.pin, field, value });
      }
    }
  }
}
quality.suspectPlaceNames = suspectNames.length;

// Detailed reports for fixing the source file. Kept out of public/ so they are never deployed.
const reportDir = path.resolve('data/reports');
fs.mkdirSync(reportDir, { recursive: true });
const toCsv = (items) => {
  if (!items.length) return 'none\n';
  const cols = Object.keys(items[0]);
  const esc = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  return [cols.join(','), ...items.map((i) => cols.map((c) => esc(i[c])).join(','))].join('\n') + '\n';
};
fs.writeFileSync(path.join(reportDir, 'rejected_rows.csv'), toCsv(rejected));
fs.writeFileSync(path.join(reportDir, 'suspect_place_names.csv'), toCsv(suspectNames));
fs.writeFileSync(path.join(reportDir, 'suspect_coordinates.csv'), toCsv(suspects.sort((a, b) => b.kmFromDistrictMedian - a.kmFromDistrictMedian)));
fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify({ ...manifest, quality }));

/* ---------- report ---------- */
console.log(`\nRead ${quality.rowsRead} rows from ${inputs.length} file(s)`);
console.log(`Kept ${quality.kept} centres in ${states.length} state(s)/UT(s), written to ${outDir}`);
const dropped = quality.rowsRead - quality.kept;
if (dropped) {
  console.log(`Dropped ${dropped}: ${quality.droppedMissingCoords} without coordinates, ${quality.droppedOutsideIndia} outside India, ` +
    `${quality.droppedMissingPlace} missing state/district/pincode, ${quality.droppedDuplicates} duplicates`);
}
if (quality.repairedShiftedRows) console.log(`Repaired ${quality.repairedShiftedRows} rows that were shifted one column left (centre name missing, shown as Unknown)`);
if (quality.repeatedHeaderRows) console.log(`Ignored ${quality.repeatedHeaderRows} repeated header row(s) inside the data`);
if (quality.suspectCoordinates) console.log(`${quality.suspectCoordinates} centres lie 150+ km from their district's other centres (kept; see data/reports/suspect_coordinates.csv)`);
if (quality.suspectPlaceNames) console.log(`${quality.suspectPlaceNames} place names look truncated or mistyped (e.g. a district called "C"); see data/reports/suspect_place_names.csv`);
console.log('Reports written to data/reports/');
if (quality.swappedLatLng) console.log(`Fixed ${quality.swappedLatLng} rows where latitude and longitude were swapped`);
if (quality.unmappedStates.length) console.log(`State names not recognised (code guessed): ${quality.unmappedStates.join(', ')}`);
if (!stationIdReliable) console.log('Station ID values are not unique (likely rounded by Excel), so they were left out. Export the column as text to keep them.');
console.log('Top states:', states.slice(0, 5).map((s) => `${s.name} ${s.centres}`).join(', '));
