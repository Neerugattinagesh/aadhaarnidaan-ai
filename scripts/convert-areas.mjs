#!/usr/bin/env node
/**
 * Converts a master list of AREAS (every pincode / district / sub-district, whether or not it has a
 * centre) into public/data/areas.json. The assistant compares this list with the centre list to find
 * areas that have no Aadhaar centre at all. The centre list alone cannot show that, because an area
 * with no centre never appears in it.
 *
 *   npm run areas -- "C:\path\to\pincode_master.xlsx" [more files...]
 *
 * Recognised columns (case and spacing ignored; use whichever you have):
 *   Pincode | State | District | Sub District (or Tehsil / Taluk / Block / Mandal) | Latitude | Longitude
 * Pincode is the most reliable way to match, so a pincode-wise file is best.
 */
import fs from 'node:fs';
import path from 'node:path';
import { clean, key, normaliseState, cellValue, readRowValues } from './lib/common.mjs';

const argv = process.argv.slice(2);
const outIdx = argv.indexOf('--out');
const outDir = path.resolve(outIdx >= 0 ? argv[outIdx + 1] : 'public/data');
const inputs = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--out');
if (inputs.length === 0 || inputs.some((f) => !fs.existsSync(f))) {
  console.error('Usage: npm run areas -- <file.xlsx|file.csv> [more files...]');
  process.exit(1);
}

const SYNONYMS = {
  pincode: ['pincode', 'pin', 'pincodes', 'postalcode'],
  state: ['state', 'statename', 'statedescription'],
  district: ['district', 'districtname', 'districtdescription'],
  subDistrict: ['subdistrict', 'subdistrictname', 'tehsil', 'tehsilname', 'taluk', 'taluka', 'mandal', 'block', 'blockname'],
  lat: ['latitude', 'lat'],
  lng: ['longitude', 'long', 'lng', 'lon'],
};
const colFor = (h) => Object.entries(SYNONYMS).find(([, names]) => names.includes(key(h)))?.[0] ?? null;

const pins = new Map();
const districts = new Map();
const subDistricts = new Map();
const quality = { rowsRead: 0, noState: 0, badPincode: 0, unmappedStates: new Set(), files: [] };
const num = (v) => {
  const n = Number(String(v).trim());
  return Number.isFinite(n) && n !== 0 ? n : null;
};

for (const file of inputs) {
  let header = null;
  let count = 0;
  await readRowValues(file, (values) => {
    if (!header) {
      header = values.map((h) => colFor(cellValue(h)));
      if (!header.includes('state') || !header.some((h) => h === 'pincode' || h === 'district' || h === 'subDistrict')) {
        console.error(`${path.basename(file)}: needs a State column plus at least one of Pincode, District or Sub District.\nFound: ${values.map(cellValue).join(' | ')}`);
        process.exit(1);
      }
      return;
    }
    const r = {};
    header.forEach((h, i) => {
      if (h) r[h] = cellValue(values[i]);
    });
    if (Object.values(r).some((v) => key(v) === 'pincode' || key(v) === 'state')) return; // repeated header
    count++;
    quality.rowsRead++;
    const st = normaliseState(r.state);
    if (!st.name) return void quality.noState++;
    const code = st.code ?? st.name.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase();
    if (!st.code) quality.unmappedStates.add(st.name);
    const district = clean(r.district);
    const sub = clean(r.subDistrict);
    if (district) districts.set(`${code}|${key(district)}`, { state: st.name, code, district });
    if (district && sub) subDistricts.set(`${code}|${key(district)}|${key(sub)}`, { state: st.name, code, district, subDistrict: sub });
    if (r.pincode !== undefined) {
      const pin = String(r.pincode).replace(/\D/g, '').padStart(6, '0').slice(-6);
      if (!/^\d{6}$/.test(pin) || pin === '000000') return void quality.badPincode++;
      const lat = num(r.lat);
      const lng = num(r.lng);
      const e = pins.get(pin) ?? { pin, state: st.name, code, district, subDistrict: sub, n: 0, la: 0, lo: 0 };
      if (lat != null && lng != null && lat >= 6 && lat <= 37.6 && lng >= 67 && lng <= 98) {
        e.n++;
        e.la += lat;
        e.lo += lng;
      }
      pins.set(pin, e);
    }
  });
  quality.files.push(`${path.basename(file)}: ${count} rows`);
}

const out = {
  generatedAt: new Date().toISOString(),
  source: inputs.map((f) => path.basename(f)).join(', '),
  pincodes: [...pins.values()].map(({ n, la, lo, ...p }) => ({ ...p, ...(n ? { lat: +(la / n).toFixed(5), lng: +(lo / n).toFixed(5) } : {}) })),
  districts: [...districts.values()],
  subDistricts: [...subDistricts.values()],
};
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'areas.json'), JSON.stringify(out));

console.log(quality.files.join('\n'));
console.log(`\nSaved ${out.pincodes.length} pincodes, ${out.districts.length} districts and ${out.subDistricts.length} sub-districts to ${path.join(outDir, 'areas.json')}`);
if (quality.noState) console.log(`Skipped ${quality.noState} rows without a state`);
if (quality.badPincode) console.log(`Skipped ${quality.badPincode} rows with an invalid pincode`);
if (quality.unmappedStates.size) console.log(`State names not recognised: ${[...quality.unmappedStates].join(', ')}`);
