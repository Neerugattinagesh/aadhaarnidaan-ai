#!/usr/bin/env node
/**
 * Downloads a dataset from the data.gov.in API into a CSV file.
 * Built for "Aadhaar Biometric Monthly Update Data", but works with any data.gov.in resource.
 *
 * Setup (once):
 *   1. Create a file named .env in the project root containing one line:
 *        DATA_GOV_API_KEY=your_key_here
 *      (.env is git-ignored. Never paste the key into src/ code: it would be public in the browser.)
 *   2. Find the dataset's resource ID: on the dataset page on data.gov.in, open the API option.
 *      The URL looks like https://api.data.gov.in/resource/<RESOURCE-ID>?api-key=...
 *
 * Run:
 *   npm run biometric -- <RESOURCE-ID>
 *   npm run biometric -- <RESOURCE-ID> --max 2000      (small test download)
 *
 * Output: data/raw/biometric_monthly.csv
 */
import fs from 'node:fs';
import path from 'node:path';

function loadEnv() {
  const file = path.resolve('.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
loadEnv();

const args = process.argv.slice(2);
const maxIdx = args.indexOf('--max');
const maxRows = maxIdx >= 0 ? Number(args[maxIdx + 1]) : Infinity;
const resource = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--max') ?? process.env.BIOMETRIC_RESOURCE_ID;
const key = process.env.DATA_GOV_API_KEY;
const base = (process.env.DATA_GOV_BASE ?? 'https://api.data.gov.in/resource').replace(/\/$/, '');
const outFile = path.resolve(process.env.OUT_FILE ?? 'data/raw/biometric_monthly.csv');
const PAGE = 1000;

if (!key) fail('DATA_GOV_API_KEY is not set. Add it to a .env file in the project root.');
if (!resource) fail('Resource ID missing. Usage: npm run biometric -- <RESOURCE-ID>');

function fail(msg) {
  console.error(`\n${msg}\n`);
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchPage(offset) {
  const url = new URL(`${base}/${resource}`);
  url.searchParams.set('api-key', key);
  url.searchParams.set('format', 'json');
  url.searchParams.set('limit', String(PAGE));
  url.searchParams.set('offset', String(offset));

  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      if (res.status === 401 || res.status === 403) {
        fail(`The server rejected the request (HTTP ${res.status}). Check the API key, and that the key's account has access to this dataset.`);
      }
      if (res.status === 404) {
        fail('HTTP 404: the resource ID is wrong, or this dataset has no API. If the dataset page says "API does not exist", use its CSV Download button instead.');
      }
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
      if (!res.ok) fail(`Unexpected response: HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      if (attempt === 4) fail(`Could not fetch data after 4 tries: ${err.message}`);
      const wait = 1500 * attempt;
      console.log(`  retrying in ${wait / 1000}s (${err.message})`);
      await sleep(wait);
    }
  }
}

const csvCell = (v) => {
  const s = v == null ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

fs.mkdirSync(path.dirname(outFile), { recursive: true });
const out = fs.createWriteStream(outFile);
let columns = null;
let offset = 0;
let total = Infinity;
let written = 0;

console.log(`Downloading resource ${resource} ...`);
while (offset < total && written < maxRows) {
  const page = await fetchPage(offset);
  if (page.status === 'error' || page.error) fail(`API error: ${page.message ?? page.error}`);
  total = Number(page.total ?? page.count ?? 0);
  const records = page.records ?? [];
  if (records.length === 0) break;

  if (!columns) {
    columns = (page.field ?? page.fields)?.map((f) => f.id) ?? Object.keys(records[0]);
    out.write(columns.map(csvCell).join(',') + '\n');
    console.log(`Columns: ${columns.join(', ')}`);
    console.log(`Total rows reported by the API: ${total}`);
  }
  for (const r of records) {
    if (written >= maxRows) break;
    out.write(columns.map((c) => csvCell(r[c])).join(',') + '\n');
    written++;
  }
  offset += records.length;
  process.stdout.write(`\r  ${written} / ${Number.isFinite(total) ? total : '?'} rows`);
  await sleep(250); // be polite to the API
}
out.end();
await new Promise((r) => out.on('finish', r));
console.log(`\n\nSaved ${written} rows to ${outFile}`);
