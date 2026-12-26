#!/usr/bin/env node
/**
 * Reads the Census 2011 "India / State / District / Sub-district / Town / Ward" workbook and writes
 * public/data/census.json with state-level population, so activity can be shown per 1,000 people.
 *
 *   npm run census -- "C:\path\to\2011-IndiaStateDistSbDistTwnWrd-0000.xlsx"
 *
 * Only STATE rows with TRU = Total are kept (the file is ~57 MB, so it is streamed).
 *
 * 2011 boundaries differ from today's, so these states are combined/split to match the centre list:
 *   Andhra Pradesh (2011) = AP + Telangana today      Jammu & Kashmir (2011) = J&K + Ladakh today
 *   Daman & Diu + Dadra & Nagar Haveli (2011) = one union territory today
 * For the combined groups the figure is stored once, under `groups`, and each member state points to it.
 * Districts are NOT used: many districts have been created since 2011, so district populations would not line up.
 */
import fs from 'node:fs';
import path from 'node:path';
import { cellValue } from './lib/common.mjs';

const file = process.argv[2];
if (!file || !fs.existsSync(file)) {
  console.error('Usage: npm run census -- <census-workbook.xlsx>');
  process.exit(1);
}
const outFile = path.resolve('public/data/census.json');

import ExcelJS from 'exceljs';

const ix = {};
const rows = [];
// The workbook has two sheets ("Data" and "Record Structure"); stream it and use the sheet whose header has a Level column.
const reader = new ExcelJS.stream.xlsx.WorkbookReader(file, { sharedStrings: 'cache', hyperlinks: 'ignore', styles: 'ignore', worksheets: 'emit' });
let found = false;
for await (const sheet of reader) {
  let header = null;
  for await (const row of sheet) {
    const values = row.values.slice(1);
    if (!header) {
      header = values.map((h) => String(cellValue(h)));
      if (!header.includes('Level')) break; // not the data sheet
      header.forEach((h, i) => (ix[h] = i));
      for (const need of ['Level', 'Name', 'TRU', 'TOT_P', 'P_06']) {
        if (!(need in ix)) { console.error(`Column ${need} not found. Header: ${header.slice(0, 12).join(' | ')}`); process.exit(1); }
      }
      found = true;
      continue;
    }
    if (cellValue(values[ix.Level]) !== 'STATE' || cellValue(values[ix.TRU]) !== 'Total') continue;
    rows.push({ name: String(cellValue(values[ix.Name])), pop: Number(cellValue(values[ix.TOT_P])), age06: Number(cellValue(values[ix.P_06])) });
  }
  if (found) break;
}
if (!found) { console.error('No sheet with a "Level" column was found. Is this the Census 2011 Primary Census Abstract workbook?'); process.exit(1); }

const key = (s) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z]/g, '');
const find = (k) => rows.find((r) => key(r.name) === key(k));
const need = (k) => find(k) ?? (console.error(`State row not found in workbook: ${k}`), process.exit(1));

const groups = {
  AP_TS: { label: 'Andhra Pradesh + Telangana (2011: one state)', members: ['AP', 'TS'], ...need('Andhra Pradesh') },
  JK_LA: { label: 'Jammu & Kashmir + Ladakh (2011: one state)', members: ['JK', 'LA'], ...need('Jammu & Kashmir') },
};
const dnh = need('Dadra & Nagar Haveli'), dd = need('Daman & Diu');
groups.DD = { label: 'Dadra & Nagar Haveli and Daman & Diu', members: ['DD'], name: 'DNH + DD', pop: dnh.pop + dd.pop, age06: dnh.age06 + dd.age06 };

const states = {};
const direct = {
  AN: 'Andaman & Nicobar Islands', AR: 'Arunachal Pradesh', AS: 'Assam', BR: 'Bihar', CH: 'Chandigarh', CG: 'Chhattisgarh', DL: 'NCT of Delhi',
  GA: 'Goa', GJ: 'Gujarat', HR: 'Haryana', HP: 'Himachal Pradesh', JH: 'Jharkhand', KA: 'Karnataka', KL: 'Kerala', LD: 'Lakshadweep',
  MP: 'Madhya Pradesh', MH: 'Maharashtra', MN: 'Manipur', ML: 'Meghalaya', MZ: 'Mizoram', NL: 'Nagaland', OD: 'Odisha', PY: 'Puducherry',
  PB: 'Punjab', RJ: 'Rajasthan', SK: 'Sikkim', TN: 'Tamil Nadu', TR: 'Tripura', UP: 'Uttar Pradesh', UK: 'Uttarakhand', WB: 'West Bengal',
};
for (const [code, nm] of Object.entries(direct)) {
  const r = need(nm);
  states[code] = { population2011: r.pop, population0to6_2011: r.age06, basis: 'state' };
}
for (const [gk, g] of Object.entries(groups)) {
  for (const m of g.members) {
    // Members of a combined group share the group's figure only when the group has more than one member.
    states[m] = g.members.length === 1
      ? { population2011: g.pop, population0to6_2011: g.age06, basis: 'state' }
      : { population2011: null, population0to6_2011: null, basis: 'combined', group: gk };
  }
}
const out = {
  source: path.basename(file),
  censusYear: 2011,
  note: 'Census 2011 is 15 years old; populations have grown, so use per-1,000 figures to compare states, not as current rates.',
  states,
  groups: Object.fromEntries(Object.entries(groups).map(([k, g]) => [k, { label: g.label, members: g.members, population2011: g.pop, population0to6_2011: g.age06 }])),
};
fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
console.log(`Wrote ${path.relative('.', outFile)}: ${Object.keys(states).length} states/UTs, ${Object.keys(groups).length} combined groups`);
