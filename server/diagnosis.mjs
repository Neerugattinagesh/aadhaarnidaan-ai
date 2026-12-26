/**
 * District-diagnosis tools for the assistant. They read the files the Python pipeline writes to
 * public/data/diagnosis/ (district dossiers, rankings, MBU, socio-economic, schemes, migration).
 * Every number the model states must come from one of these tools.
 */
import fs from 'node:fs';
import path from 'node:path';
import { matchName, norm } from './data.mjs';

const readJson = (f) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null);

export function loadDiagnosis(dir = path.resolve('public/data/diagnosis')) {
  const index = readJson(path.join(dir, 'index.json'));
  if (!index) return null;
  const by = (name) => new Map((readJson(path.join(dir, `${name}.json`)) ?? []).map((r) => [r.key, r]));
  const mbu = by('mbu'), socio = by('socioeconomic'), mig = by('migration'), sch = by('schemes_district');
  const recs = new Map();
  for (const r of readJson(path.join(dir, 'recommendations.json')) ?? []) (recs.get(r.key) ?? recs.set(r.key, []).get(r.key)).push(r);

  // One flat table per district so rankings and filters can use any numeric field.
  const rows = index.map((i) => {
    const r = { key: i.key, state: i.state, district: i.district, tier: i.tier, status: i.status };
    for (const [k, v] of Object.entries(i)) {
      if (k === 'components' && v) for (const [c, x] of Object.entries(v)) r[`component_${c}`] = x;
      else if (typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && !['key', 'file', 'state', 'district'].includes(k))) r[k] = v;
    }
    const add = (prefix, src, skip = []) => {
      if (!src) return;
      for (const [k, v] of Object.entries(src)) {
        if (['key', 'state', 'district', ...skip].includes(k)) continue;
        if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string') r[`${prefix}${k}`] = v;
      }
    };
    add('mbu_', mbu.get(i.key), ['top_school']);
    add('socio_', socio.get(i.key));
    add('migration_', mig.get(i.key));
    add('nfhs_', sch.get(i.key));
    return r;
  });
  const metrics = new Map();
  for (const r of rows) for (const [k, v] of Object.entries(r)) if (typeof v === 'number') metrics.set(k, (metrics.get(k) ?? 0) + 1);
  return { dir, rows, byKey: new Map(rows.map((r) => [r.key, r])), recs, metrics, national: readJson(path.join(dir, 'national.json')), pinIndex: readJson(path.join(dir, 'pin_index.json')) ?? {}, cache: new Map() };
}

const clip = (n, lo, hi, d) => Math.min(hi, Math.max(lo, Number.isFinite(Number(n)) ? Math.floor(Number(n)) : d));
const obj = (properties, required = []) => ({ type: 'object', properties, required });
const MAXCHARS = 7000;

function dossier(dg, key) {
  if (dg.cache.has(key)) return dg.cache.get(key);
  const row = dg.byKey.get(key);
  const f = row && path.join(dg.dir, 'districts', `${key.replace('|', '__')}.json`);
  const d = f && fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
  if (dg.cache.size > 40) dg.cache.clear();
  dg.cache.set(key, d);
  return d;
}

function resolve(dg, args) {
  const q = args.district ?? args.query ?? '';
  const pool = args.state ? dg.rows.filter((r) => matchName(args.state, [r], (x) => x.state).kind !== 'none') : dg.rows;
  const m = matchName(q, pool, (r) => r.district);
  if ((m.kind === 'exact' || m.kind === 'partial' || m.kind === 'fuzzy') && m.matches.length === 1) return { ok: true, row: m.matches[0], note: m.kind === 'fuzzy' ? `Matched "${q}" to ${m.matches[0].district} by spelling` : undefined };
  const exact = m.matches.filter((r) => norm(r.district) === norm(q));
  if (exact.length === 1) return { ok: true, row: exact[0] };
  if (m.matches.length) return { ok: false, ambiguous: true, error: `"${q}" matches more than one district. Ask which, or add a state.`, options: m.matches.slice(0, 10).map((r) => `${r.district} (${r.state})`) };
  return { ok: false, error: `No district called "${q}" in the diagnosis data (781 districts).`, hint: 'Try find_district with a shorter name, or check spelling.' };
}

const trim = (v, depth = 0) => {
  if (Array.isArray(v)) return v.length > 12 ? [...v.slice(0, 12).map((x) => trim(x, depth + 1)), `... ${v.length - 12} more`] : v.map((x) => trim(x, depth + 1));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, trim(x, depth + 1)]));
  return typeof v === 'string' && v.length > 400 ? `${v.slice(0, 400)}...` : v;
};
const fit = (o) => {
  const s = JSON.stringify(o);
  return s.length <= MAXCHARS ? o : { truncated: true, note: 'Section too long; showing the start. Ask for a narrower section or use sub_key.', text: s.slice(0, MAXCHARS) };
};

const SECTIONS = ['headline', 'dcri', 'trend', 'peer', 'migration', 'enrolment', 'secc', 'biometric', 'demographic', 'migration_census', 'socioeconomic', 'scheme_context', 'connectivity', 'weather', 'population', 'enrolment_review', 'quality_flags', 'infrastructure', 'child_mbu', 'forecast', 'anomalies', 'recommendations', 'audit', 'timeline', 'pincodes', 'centre_list'];

export const DIAG_TOOLS = [
  {
    name: 'find_district',
    description: 'Search districts by name (partial or misspelt is fine). Returns key, state, DCRI tier and rank. Use first when unsure of the exact name.',
    input_schema: obj({ query: { type: 'string' }, state: { type: 'string' } }, ['query']),
    run(a, _d, dg) {
      const pool = a.state ? dg.rows.filter((r) => norm(r.state).includes(norm(a.state))) : dg.rows;
      const m = matchName(a.query, pool, (r) => r.district);
      return { matches: m.matches.slice(0, 10).map((r) => ({ district: r.district, state: r.state, tier: r.tier, rank: r.rank, dcri: r.dcri })), match_kind: m.kind };
    },
  },
  {
    name: 'district_profile',
    description: 'One-call overview of a district: DCRI score/tier/rank and components, population and Aadhaar-holder ESTIMATES, centres, update trend, biometric/demographic update counts, new-enrolment review, anomalies, forecast, MBU camp condition, socio-economic band, NFHS service coverage, top recommendations and quality flags. Use for any "tell me about district X" question, then district_section for detail.',
    input_schema: obj({ district: { type: 'string' }, state: { type: 'string' } }, ['district']),
    run(a, _d, dg) {
      const r = resolve(dg, a);
      if (!r.ok) return r;
      const d = dossier(dg, r.row.key);
      if (!d) return { error: 'Dossier file missing for this district.' };
      const mbu = d.child_mbu ?? {};
      return fit({
        note: r.note, district: d.district, state: d.state, headline: d.headline, dcri: d.dcri, trend: d.trend, peer: d.peer,
        biometric: d.biometric, demographic: d.demographic, enrolment_review: d.enrolment_review && { level: d.enrolment_review.level, enrolments: d.enrolment_review.enrolments, per_1000: d.enrolment_review.per_1000, denominator_check: d.enrolment_review.denominator_check },
        child_mbu: { camp_decision: mbu.camp_decision, proxy_percentile: mbu.proxy_percentile, shortfall_flag: mbu.shortfall_flag, yoy_same_months: mbu.yoy_same_months },
        anomalies: (d.anomalies ?? []).slice(0, 5), forecast_summary: d.forecast?.forecast?.slice(0, 3),
        socioeconomic: d.socioeconomic && { band: d.socioeconomic.band, index: d.socioeconomic.index, reliability: d.socioeconomic.reliability, aspirational_district: d.socioeconomic.aspirational },
        recommendations: (d.recommendations ?? []).slice(0, 4).map((x) => ({ code: x.code, title: x.title, priority: x.priority, action: x.recommended_action, why: x.why })),
        quality_flags: d.quality_flags, sections_available: SECTIONS,
      });
    },
  },
  {
    name: 'district_section',
    description: `Full detail for one section of a district dossier. Sections: ${SECTIONS.join(', ')}. Use for weather, connectivity (bank/mobile/internet 2011), socioeconomic (SECC), scheme_context (NFHS), migration_census, child_mbu (camps, schools), anomalies (with hypotheses), forecast, pincodes, centre_list, infrastructure. timeline is monthly updates.`,
    input_schema: obj({ district: { type: 'string' }, state: { type: 'string' }, section: { type: 'string', enum: SECTIONS }, limit: { type: 'integer', description: 'Max list items (default 12).' } }, ['district', 'section']),
    run(a, _d, dg) {
      const r = resolve(dg, a);
      if (!r.ok) return r;
      if (!SECTIONS.includes(a.section)) return { error: `Unknown section. Choose from: ${SECTIONS.join(', ')}` };
      const d = dossier(dg, r.row.key);
      const v = d?.[a.section];
      if (v == null) return { error: `No "${a.section}" data for ${r.row.district}.` };
      const lim = clip(a.limit, 1, 40, 12);
      const cut = (x) => (Array.isArray(x) ? x.slice(0, lim) : x);
      let out = v;
      if (Array.isArray(v)) out = { total_items: v.length, items: cut(v) };
      else if (v && typeof v === 'object') out = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, Array.isArray(x) && x.length > lim ? { total_items: x.length, items: x.slice(0, lim) } : x]));
      return fit({ district: r.row.district, state: r.row.state, section: a.section, data: out });
    },
  },
  {
    name: 'list_metrics',
    description: 'List the numeric fields available for rank_districts / compare_districts (DCRI components, MBU, socio-economic, migration, NFHS, update rates) with how many districts have each. Call when unsure which metric name to use.',
    input_schema: obj({ contains: { type: 'string', description: 'Optional substring filter.' } }),
    run(a, _d, dg) {
      const all = [...dg.metrics].filter(([k]) => !a.contains || k.includes(String(a.contains).toLowerCase()));
      return { metrics: all.map(([k, n]) => `${k} (${n} districts)`).slice(0, 150), categorical_filters: ['tier (CRITICAL/HIGH/MODERATE/LOW)', 'mbu_condition (A-E)', 'socio_band', 'state', 'status'] };
    },
  },
  {
    name: 'rank_districts',
    description: 'Rank or filter districts by any numeric metric (see list_metrics), optionally within a state, tier, MBU condition or socio-economic band. Districts with a missing value are skipped (never counted as zero). Use for "which districts have lowest/highest ...", "top 10 critical districts in UP", "districts with low health insurance and high DCRI".',
    input_schema: obj({
      metric: { type: 'string', description: 'e.g. dcri, rank, nfhs_health_insurance, mbu_far_students, bio_per_1000_5_17, socio_index, population_2025_est' },
      order: { type: 'string', enum: ['desc', 'asc'] }, limit: { type: 'integer', description: '1-30, default 10' },
      state: { type: 'string' }, tier: { type: 'string', enum: ['CRITICAL', 'HIGH', 'MODERATE', 'LOW'] },
      mbu_condition: { type: 'string', enum: ['A', 'B', 'C', 'D', 'E'] }, socio_band: { type: 'string' },
      min_value: { type: 'number' }, max_value: { type: 'number' },
      also_show: { type: 'array', items: { type: 'string' }, description: 'Extra metric names to include per row.' },
    }, ['metric']),
    run(a, _d, dg) {
      if (!dg.metrics.has(a.metric)) {
        const close = [...dg.metrics.keys()].filter((k) => k.includes(norm(a.metric).replace(/ /g, '_')) || a.metric.includes(k)).slice(0, 8);
        return { error: `Unknown metric "${a.metric}". Use list_metrics.`, similar: close };
      }
      let rows = dg.rows.filter((r) => typeof r[a.metric] === 'number');
      const total = rows.length;
      if (a.state) rows = rows.filter((r) => norm(r.state) === norm(a.state) || norm(r.state).includes(norm(a.state)));
      if (a.tier) rows = rows.filter((r) => r.tier === a.tier);
      if (a.mbu_condition) rows = rows.filter((r) => r.mbu_condition === a.mbu_condition);
      if (a.socio_band) rows = rows.filter((r) => norm(r.socio_band ?? '') === norm(a.socio_band));
      if (Number.isFinite(a.min_value)) rows = rows.filter((r) => r[a.metric] >= a.min_value);
      if (Number.isFinite(a.max_value)) rows = rows.filter((r) => r[a.metric] <= a.max_value);
      const dir = a.order === 'asc' ? 1 : -1;
      rows = [...rows].sort((x, y) => dir * (x[a.metric] - y[a.metric]));
      const extra = (a.also_show ?? []).filter((m) => dg.metrics.has(m) || ['tier'].includes(m)).slice(0, 4);
      return {
        metric: a.metric, order: a.order ?? 'desc', districts_with_value_in_scope: rows.length, districts_with_value_nationally: total,
        rows: rows.slice(0, clip(a.limit, 1, 30, 10)).map((r) => ({ district: r.district, state: r.state, [a.metric]: r[a.metric], tier: r.tier, ...Object.fromEntries(extra.map((m) => [m, r[m]])) })),
        caveat: 'Missing values are skipped, not treated as zero. DCRI covers 659 ranked districts; TN and UP update files are truncated so their rates are not computed.',
      };
    },
  },
  {
    name: 'compare_districts',
    description: 'Side-by-side comparison of 2-5 districts on the main indicators (or on chosen metrics).',
    input_schema: obj({ districts: { type: 'array', items: { type: 'string' }, description: 'District names, optionally "Name, State".' }, metrics: { type: 'array', items: { type: 'string' } } }, ['districts']),
    run(a, _d, dg) {
      const picks = []; const problems = [];
      for (const raw of (a.districts ?? []).slice(0, 5)) {
        const [dn, st] = String(raw).split(',').map((s) => s.trim());
        const r = resolve(dg, { district: dn, state: st });
        r.ok ? picks.push(r.row) : problems.push({ asked: raw, ...r });
      }
      const defaults = ['dcri', 'rank', 'tier', 'population_2025_est', 'centres', 'holders_formula', 'bio_per_1000_5_17', 'bio_yoy', 'enrol_per_1000', 'component_access', 'component_network', 'component_child_mbu', 'mbu_condition', 'socio_index', 'socio_band', 'nfhs_health_insurance', 'nfhs_women_literate'];
      const ms = (a.metrics?.length ? a.metrics : defaults).slice(0, 20);
      return { districts: picks.map((r) => ({ district: r.district, state: r.state, ...Object.fromEntries(ms.map((m) => [m, r[m] ?? null])) })), problems, note: 'null = not available for that district. holders_formula is an ESTIMATE.' };
    },
  },
  {
    name: 'state_summary',
    description: 'Aggregate view of one state: tier counts, districts with the highest/lowest DCRI, average of a metric across its districts.',
    input_schema: obj({ state: { type: 'string' }, metric: { type: 'string', description: 'Optional metric to average (skips missing).' } }, ['state']),
    run(a, _d, dg) {
      const rows = dg.rows.filter((r) => norm(r.state) === norm(a.state) || norm(r.state).includes(norm(a.state)));
      if (!rows.length) return { error: `No state "${a.state}"`, suggestions: [...new Set(dg.rows.map((r) => r.state))].slice(0, 40) };
      const tiers = {}; for (const r of rows) tiers[r.tier ?? 'UNRANKED'] = (tiers[r.tier ?? 'UNRANKED'] ?? 0) + 1;
      const ranked = rows.filter((r) => typeof r.dcri === 'number').sort((x, y) => y.dcri - x.dcri);
      let avg; if (a.metric && dg.metrics.has(a.metric)) { const v = rows.map((r) => r[a.metric]).filter((x) => typeof x === 'number'); avg = { metric: a.metric, districts_with_value: v.length, simple_mean_of_districts: v.length ? +(v.reduce((s, x) => s + x, 0) / v.length).toFixed(2) : null, note: 'Unweighted mean of district values, not a population-weighted state figure.' }; }
      return { state: rows[0].state, districts: rows.length, tiers, highest_dcri: ranked.slice(0, 5).map((r) => ({ district: r.district, dcri: r.dcri, tier: r.tier })), lowest_dcri: ranked.slice(-5).map((r) => ({ district: r.district, dcri: r.dcri, tier: r.tier })), avg };
    },
  },
  {
    name: 'national_overview',
    description: 'Country-level facts about the diagnosis: number of districts, tier counts, DCRI weights, thresholds and data ingestion notes.',
    input_schema: obj({}),
    run(_a, _d, dg) { return fit(trim(dg.national ?? { error: 'not loaded' })); },
  },
  {
    name: 'pincode_district',
    description: 'Which district a 6-digit pincode belongs to in the diagnosis data, plus that pincode’s activity flag if it has one. For a full district view call district_profile afterwards.',
    input_schema: obj({ pincode: { type: 'string' } }, ['pincode']),
    run(a, _d, dg) {
      const pin = String(a.pincode ?? '').replace(/\D/g, '');
      const key = dg.pinIndex[pin];
      if (!key) return { error: `Pincode ${pin} is not in the diagnosis index.` };
      const row = dg.byKey.get(Array.isArray(key) ? key[0] : key);
      return { pincode: pin, district: row?.district ?? key, state: row?.state, tier: row?.tier };
    },
  },
  {
    name: 'district_recommendations',
    description: 'The rule-based policy recommendations for a district with evidence strength and rationale. Use for "what should be done in X" before giving your own reasoning.',
    input_schema: obj({ district: { type: 'string' }, state: { type: 'string' } }, ['district']),
    run(a, _d, dg) {
      const r = resolve(dg, a);
      if (!r.ok) return r;
      const d = dossier(dg, r.row.key);
      return fit({ district: r.row.district, state: r.row.state, tier: r.row.tier, drivers: r.row.drivers, recommendations: d?.recommendations ?? [], mbu_camp_decision: d?.child_mbu?.camp_decision });
    },
  },
];
