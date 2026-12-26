/** Shared by the data scripts: state codes, text cleaning and spreadsheet reading. */
import fs from 'node:fs';
import ExcelJS from 'exceljs';

export const STATE_CODES = {
  'andaman and nicobar islands': 'AN', 'andhra pradesh': 'AP', 'arunachal pradesh': 'AR', assam: 'AS',
  bihar: 'BR', chandigarh: 'CH', chhattisgarh: 'CG', 'dadra and nagar haveli and daman and diu': 'DD',
  'dadra and nagar haveli': 'DD', 'daman and diu': 'DD', delhi: 'DL', 'nct of delhi': 'DL', goa: 'GA',
  gujarat: 'GJ', haryana: 'HR', 'himachal pradesh': 'HP', 'jammu and kashmir': 'JK', jharkhand: 'JH',
  karnataka: 'KA', kerala: 'KL', ladakh: 'LA', lakshadweep: 'LD', 'madhya pradesh': 'MP',
  maharashtra: 'MH', manipur: 'MN', meghalaya: 'ML', mizoram: 'MZ', nagaland: 'NL', odisha: 'OD',
  orissa: 'OD', puducherry: 'PY', pondicherry: 'PY', punjab: 'PB', rajasthan: 'RJ', sikkim: 'SK',
  'tamil nadu': 'TN', telangana: 'TS', tripura: 'TR', 'uttar pradesh': 'UP', uttarakhand: 'UK',
  uttaranchal: 'UK', 'west bengal': 'WB',
};

export const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
export const key = (s) => clean(s).toLowerCase().replace(/[^a-z0-9]/g, '');

/** "SULTANPUR" or "sultanpur" becomes "Sultanpur"; mixed case is left alone. */
export const tidy = (v) => {
  const s = clean(v);
  const letters = s.replace(/[^A-Za-z]/g, '');
  if (letters && (letters === letters.toUpperCase() || letters === letters.toLowerCase())) {
    return s.toLowerCase().replace(/(^|[\s(/-])([a-z])/g, (_, a, b) => a + b.toUpperCase());
  }
  return s;
};

export const normaliseState = (name) => {
  const k = clean(name).toLowerCase().replace(/&/g, 'and').replace(/\s+/g, ' ');
  return { name: tidy(name), code: STATE_CODES[k] ?? null };
};

export const cellValue = (v) => {
  if (v == null) return '';
  if (typeof v === 'object') {
    if (v.richText) return v.richText.map((t) => t.text).join('');
    if ('result' in v) return cellValue(v.result);
    if ('text' in v) return cellValue(v.text);
    if (v instanceof Date) return v.toISOString();
    return '';
  }
  return v;
};

/** Reads the first sheet of an .xlsx or .csv file, calling onRow(valuesArray) for every row, header included. */
export async function readRowValues(file, onRow) {
  const SMALL = 40 * 1024 * 1024; // files under 40 MB are read the simple, most compatible way
  if (/\.csv$/i.test(file)) {
    const wb = new ExcelJS.Workbook();
    const ws = await wb.csv.readFile(file);
    ws.eachRow((row) => onRow(row.values.slice(1)));
  } else if (fs.statSync(file).size < SMALL) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(file);
    wb.worksheets[0].eachRow((row) => onRow(row.values.slice(1)));
  } else {
    // very large workbook: stream it to keep memory low
    const reader = new ExcelJS.stream.xlsx.WorkbookReader(file, {
      sharedStrings: 'cache', hyperlinks: 'ignore', styles: 'ignore', worksheets: 'emit',
    });
    for await (const sheet of reader) {
      for await (const row of sheet) onRow(row.values.slice(1));
      break; // first sheet only
    }
  }
}
