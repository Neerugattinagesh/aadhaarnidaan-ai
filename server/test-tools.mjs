// Tests the data tools against the real generated data. No API key or network needed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadData } from './data.mjs';
import { executeTool } from './tools.mjs';

const dir = path.resolve(process.env.TEST_DATA_DIR ?? 'public/data');
const data = loadData(dir);
const run = (n, a) => executeTool(n, a, data);
let passed = 0;
const t = (name, fn) => { fn(); passed++; console.log('ok  ', name); };

t('counts match the manifest', () => {
  const r = run('count_centres', { state: 'Uttar Pradesh' });
  assert.equal(r.total_centres, data.manifest.states.find((s) => s.code === 'UP').centres);
  assert.equal(run('count_centres', {}).total_centres, data.manifest.totals.centres);
});
t('state code, alias and lower case all resolve', () => {
  const n = run('count_centres', { state: 'Tamil Nadu' }).total_centres;
  assert.equal(run('count_centres', { state: 'tn' }).total_centres, n);
  assert.equal(run('count_centres', { state: 'tamil nadu' }).total_centres, n);
  assert.ok(run('count_centres', { state: 'Orissa' }).total_centres > 0);
});
t('unknown state returns suggestions, not a guess', () => {
  const r = run('count_centres', { state: 'Atlantis' });
  assert.ok(r.error && r.suggestions.length);
});
t('typo in a district is rejected with suggestions or matched', () => {
  const r = run('count_centres', { state: 'Tamil Nadu', district: 'Kancheepuram' });
  assert.ok(r.total_centres > 0 || r.suggestions?.length, JSON.stringify(r));
});
t('district name in several states is flagged as ambiguous', () => {
  const dup = data.districts.find((d) => data.districts.filter((x) => x.district === d.district).length > 1);
  assert.ok(dup, 'expected at least one duplicated district name');
  const r = run('count_centres', { district: dup.district });
  assert.ok(r.ambiguous && r.options.length > 1, JSON.stringify(r));
});
t('slug-style names work (hyphens)', () => {
  assert.ok(run('count_centres', { state: 'UP', district: 'kanpur-nagar' }).total_centres > 0);
});
t('rank_areas sorts and respects order', () => {
  const top = run('rank_areas', { level: 'state', limit: 3 }).rows;
  assert.equal(top.length, 3);
  assert.ok(top[0].centres >= top[1].centres && top[1].centres >= top[2].centres);
  const low = run('rank_areas', { level: 'district', state: 'Kerala', order: 'asc', limit: 3 }).rows;
  assert.ok(low[0].centres <= low[1].centres);
});
t('enrolment share ranking honours min_centres', () => {
  const r = run('rank_areas', { level: 'district', state: 'UP', metric: 'enrolment_share_pct', order: 'asc', min_centres: 20 });
  assert.ok(r.rows.every((x) => x.centres >= 20));
});
t('areas_without_enrolment lists only districts with zero enrolment centres', () => {
  const r = run('areas_without_enrolment', { state: 'Uttar Pradesh', level: 'sub_district', limit: 5 });
  assert.ok(r.areas_with_no_enrolment_centre >= r.examples.length);
  for (const e of r.examples) {
    const [, d, s] = e.name.split(' | ');
    const cs = data.centres.filter((c) => c.state === 'Uttar Pradesh' && c.district === d && c.subDistrict === s);
    assert.ok(cs.length && cs.every((c) => c.type === 'Demographic update only'));
  }
});
t('areas_without_centres says it is unavailable when no master list is loaded', () => {
  if (data.areas) return;
  const r = run('areas_without_centres', { state: 'Kerala' });
  assert.equal(r.available, false);
  assert.ok(r.reason && r.alternative);
});
t('nearest centres to a pincode are sorted by distance', () => {
  const pin = [...data.byPin.keys()][0];
  const r = run('nearest_centres', { pincode: pin, limit: 5 });
  assert.equal(r.centres.length, 5);
  for (let i = 1; i < 5; i++) assert.ok(r.centres[i].km >= r.centres[i - 1].km);
  assert.ok(r.centres[0].km < 25);
});
t('nearest enrolment centre filter works', () => {
  const r = run('nearest_centres', { pincode: [...data.byPin.keys()][5], service_level: 'enrolment', limit: 3 });
  assert.ok(r.centres.every((c) => c.service_level.startsWith('Enrolment')));
});
t('unlocatable pincode gives an error, not an invented location', () => {
  const r = run('nearest_centres', { pincode: '000001' });
  assert.ok(r.error);
});
t('lookup_pincode: pincode with no centre is stated plainly', () => {
  const free = '699999';
  assert.ok(!data.byPin.has(free));
  const r = run('lookup_pincode', { pincode: free });
  assert.equal(r.listed_centres, 0);
  assert.ok(r.statement);
});
t('bad pincode is rejected', () => {
  assert.ok(run('lookup_pincode', { pincode: '12' }).error);
});
t('operator filter and find_centres', () => {
  const r = run('find_centres', { state: 'Kerala', operator: 'post', limit: 5 });
  assert.ok(r.total_matching > 0 && r.centres.length <= 5);
});
t('data_quality reports what is missing', () => {
  const r = run('data_quality', {});
  assert.ok(r.not_available.length >= 5 && r.centres === data.manifest.totals.centres);
});
t('unknown tool and bad args do not crash', () => {
  assert.ok(run('nope', {}).error);
  assert.ok(executeTool('count_centres', null, data).total_centres > 0);
});

// With a master area list loaded (synthetic one in tests), uncovered pincodes are found exactly
if (fs.existsSync('/tmp/areas_test.json')) {
  const withAreas = { ...data, areas: JSON.parse(fs.readFileSync('/tmp/areas_test.json', 'utf8')) };
  const go = (n, a) => executeTool(n, a, withAreas);
  t('areas_without_centres finds exactly the invented uncovered pincodes', () => {
    const r = go('areas_without_centres', { state: 'Tamil Nadu', level: 'pincode', limit: 30 });
    assert.equal(r.available, true);
    assert.equal(r.areas_without_a_centre, 60, JSON.stringify(r).slice(0, 300));
    assert.ok(r.examples.every((e) => Number(e.pincode) >= 699000 && Number(e.pincode) < 699060));
    assert.ok(r.examples[0].km_to_nearest_listed_centre >= r.examples[1].km_to_nearest_listed_centre);
  });
  t('master list: districts are all covered (names differ only in case)', () => {
    const r = go('areas_without_centres', { state: 'Tamil Nadu', level: 'district' });
    assert.equal(r.areas_without_a_centre, 0, JSON.stringify(r).slice(0, 300));
  });
  t('lookup_pincode uses the master list for an uncovered pincode', () => {
    const r = go('lookup_pincode', { pincode: '699001' });
    assert.equal(r.listed_centres, 0);
    assert.equal(r.in_master_list, true);
    assert.ok(r.nearest.centres.length === 3);
  });
}

/* ---------- update activity ---------- */
const hasActivity = !!data.activity;
if (hasActivity) {
  t('activity totals add up across states', () => {
    const A = data.activity.manifest;
    const fromStates = A.states.reduce((a, s) => a + s.total, 0);
    assert.equal(fromStates, A.totals.biometric + A.totals.demographic);
    const fromPins = [...data.activity.pins.values()].reduce((a, r) => a + r.mb.reduce((x, y) => x + y, 0) + r.md.reduce((x, y) => x + y, 0), 0);
    assert.equal(fromPins, fromStates);
  });
  t('pincode activity matches its monthly numbers and centre count', () => {
    const r = run('update_activity', { pincode: '110045' });
    assert.equal(r.total_updates, r.biometric_updates + r.demographic_updates);
    assert.equal(r.listed_centres, (data.byPin.get('110045') ?? []).length);
    assert.equal(r.estimated_updates_per_centre, r.listed_centres ? Math.round(r.total_updates / r.listed_centres) : null);
  });
  t('district-level activity is refused, not invented', () => {
    assert.ok(run('update_activity', { district: 'Agra' }).error);
  });
  t('states missing a source file are excluded from comparisons and named', () => {
    const r = run('rank_activity', { level: 'state', metric: 'updates_per_centre', limit: 30 });
    assert.ok(r.excluded_for_incomplete_source_data.includes('Kerala'), JSON.stringify(r.excluded_for_incomplete_source_data));
    assert.ok(!r.rows.some((x) => x.state === 'Kerala'));
  });
  t('pincodes without a centre are real pincodes with no listed centre', () => {
    const r = run('rank_activity', { level: 'pincode', only_pincodes_without_centre: true, limit: 5 });
    assert.ok(r.rows.length === 5 && r.rows.every((x) => x.listed_centres === 0 && !data.byPin.has(x.pincode)));
    assert.ok(r.rows[0].total_updates >= r.rows[4].total_updates);
  });
  t('simulated 2026 values are not loaded anywhere', () => {
    const r = JSON.stringify(run('update_activity', {}));
    assert.ok(!/2026/.test(r.replace(/The 2026 files[^"]*/g, '')), r);
  });
}

console.log(`\n${passed} tool tests passed`);
