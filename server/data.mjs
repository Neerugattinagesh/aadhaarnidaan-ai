import fs from 'node:fs';
import path from 'node:path';
import { loadDiagnosis } from './diagnosis.mjs';

export const TYPE_ENROL = 'Enrolment (excl. 18+) + updates';
export const TYPE_ALL = 'Enrolment (all ages) + updates';
export const TYPE_DEMO = 'Demographic update only';
export const isEnrol = (c) => c.type.startsWith('Enrolment');

/** Lower-case, letters and digits only, single spaces. "Kanpur-Nagar" and "KANPUR NAGAR" compare equal. */
export const norm = (s) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export function levenshtein(a, b) {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

/** Two place names that are equal, or differ by a small spelling error (long names only). */
export const sameName = (a, b) => {
  const x = norm(a);
  const y = norm(b);
  return x === y || (Math.min(x.length, y.length) >= 6 && levenshtein(x, y) <= 2);
};

/**
 * Finds the items whose name matches a query.
 * kind: "exact" | "partial" (one name contains the other) | "fuzzy" (small spelling difference) | "none".
 */
export function matchName(query, items, getName) {
  const q = norm(query);
  if (!q) return { kind: 'none', matches: [] };
  const named = items.map((item) => ({ item, n: norm(getName(item)) }));
  const exact = named.filter((x) => x.n === q).map((x) => x.item);
  if (exact.length) return { kind: 'exact', matches: exact };
  const partial = named.filter((x) => x.n.includes(q) || (x.n.length >= 4 && q.includes(x.n))).map((x) => x.item);
  if (partial.length) return { kind: 'partial', matches: partial };
  const limit = q.length >= 9 ? 3 : q.length >= 5 ? 2 : 1;
  const fuzzy = named
    .map((x) => ({ item: x.item, d: levenshtein(q, x.n) }))
    .filter((x) => x.d <= limit)
    .sort((a, b) => a.d - b.d)
    .map((x) => x.item);
  return fuzzy.length ? { kind: 'fuzzy', matches: fuzzy } : { kind: 'none', matches: [] };
}

const count = (items, fn) => {
  const m = new Map();
  for (const it of items) m.set(fn(it), (m.get(fn(it)) ?? 0) + 1);
  return m;
};

/** Reads manifest.json, states/*.json and (optionally) areas.json produced by the data scripts. */
export function loadData(dir = path.resolve('public/data')) {
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  const centres = [];
  for (const s of manifest.states) {
    const sd = JSON.parse(fs.readFileSync(path.join(dir, 'states', `${s.code}.json`), 'utf8'));
    for (const c of sd.centres) centres.push({ ...c, stateCode: s.code, state: s.name });
  }

  const states = manifest.states.map((s) => ({ code: s.code, name: s.name }));
  const districtMap = new Map();
  const subMap = new Map();
  for (const c of centres) {
    districtMap.set(`${c.stateCode}|${c.district}`, { code: c.stateCode, state: c.state, district: c.district });
    subMap.set(`${c.stateCode}|${c.district}|${c.subDistrict}`, { code: c.stateCode, state: c.state, district: c.district, subDistrict: c.subDistrict });
  }
  const operators = [...count(centres, (c) => c.operator)].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n);
  const byPin = new Map();
  for (const c of centres) (byPin.get(c.pin) ?? byPin.set(c.pin, []).get(c.pin)).push(c);

  let areas = null;
  const areaFile = path.join(dir, 'areas.json');
  if (fs.existsSync(areaFile)) areas = JSON.parse(fs.readFileSync(areaFile, 'utf8'));

  return {
    manifest,
    activity: loadActivity(dir),
    centres,
    states,
    districts: [...districtMap.values()],
    subDistricts: [...subMap.values()],
    operators,
    byPin,
    areas,
    diagnosis: loadDiagnosis(path.join(dir, 'diagnosis')),
  };
}

/** Reads activity/manifest.json and activity/<CODE>.json (from scripts/build-activity.mjs). Returns null if not built. */
export function loadActivity(dir) {
  const mf = path.join(dir, 'activity', 'manifest.json');
  if (!fs.existsSync(mf)) return null;
  const manifest = JSON.parse(fs.readFileSync(mf, 'utf8'));
  const pins = new Map();
  for (const s of manifest.states) {
    const f = path.join(dir, 'activity', `${s.code}.json`);
    if (!fs.existsSync(f)) continue;
    for (const r of JSON.parse(fs.readFileSync(f, 'utf8')).pincodes) pins.set(r.pin, { ...r, code: s.code });
  }
  return { manifest, pins };
}
