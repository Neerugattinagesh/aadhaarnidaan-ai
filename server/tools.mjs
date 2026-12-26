/**
 * The tools the assistant can call. Every number in an answer must come from one of these, which
 * read the centre list directly. Each returns plain JSON, or { error, ... } the model can act on.
 */
import { TYPE_ALL, TYPE_DEMO, TYPE_ENROL, isEnrol, matchName, norm, sameName } from './data.mjs';

const STATE_ALIASES = {
  orissa: 'Odisha', pondicherry: 'Puducherry', uttaranchal: 'Uttarakhand', 'nct of delhi': 'Delhi',
  'new delhi': 'Delhi', 'j and k': 'Jammu And Kashmir', 'jammu kashmir': 'Jammu And Kashmir', 'a and n islands': 'Andaman And Nicobar Islands',
};

const SERVICE = {
  enrolment: isEnrol,
  enrolment_excl_18: (c) => c.type === TYPE_ENROL,
  enrolment_all_ages: (c) => c.type === TYPE_ALL,
  demographic_only: (c) => c.type === TYPE_DEMO,
};
const SERVICE_TEXT = {
  enrolment: 'offering enrolment',
  enrolment_excl_18: 'offering enrolment (excluding 18+) and updates',
  enrolment_all_ages: 'offering enrolment for all ages and updates',
  demographic_only: 'offering demographic updates only',
};

const pct = (n, d) => (d ? Math.round((n / d) * 1000) / 10 : 0);
const clip = (n, lo, hi, dflt) => Math.min(hi, Math.max(lo, Number.isFinite(Number(n)) ? Math.floor(Number(n)) : dflt));
const uniq = (list, fn) => new Set(list.map(fn)).size;

/* ---------- name resolution ---------- */

function resolveState(q, data) {
  const t = String(q).trim();
  const byCode = data.states.find((s) => s.code.toLowerCase() === t.toLowerCase());
  if (byCode) return { ok: true, state: byCode };
  const aliased = STATE_ALIASES[norm(t)] ?? t;
  const m = matchName(aliased, data.states, (s) => s.name);
  if ((m.kind === 'exact' || m.kind === 'partial') && m.matches.length === 1) return { ok: true, state: m.matches[0] };
  return {
    ok: false,
    error: m.matches.length > 1 ? `"${q}" matches several states` : `No state or union territory called "${q}" in the data`,
    suggestions: (m.matches.length ? m.matches : data.states).slice(0, 8).map((s) => s.name),
  };
}

function resolveDistrict(q, data, code) {
  const pool = code ? data.districts.filter((d) => d.code === code) : data.districts;
  const m = matchName(q, pool, (d) => d.district);
  if ((m.kind === 'exact' || m.kind === 'partial') && m.matches.length === 1) return { ok: true, district: m.matches[0] };
  if (m.matches.length > 1 && m.kind !== 'fuzzy') {
    return { ok: false, ambiguous: true, error: `"${q}" matches more than one district. Ask which one, or add a state.`, options: m.matches.slice(0, 10).map((d) => `${d.district} (${d.state})`) };
  }
  return { ok: false, error: `No district called "${q}"${code ? ' in that state' : ''} in the data`, suggestions: m.matches.slice(0, 6).map((d) => `${d.district} (${d.state})`) };
}

function resolveSub(q, data, code, district) {
  const pool = data.subDistricts.filter((s) => (!code || s.code === code) && (!district || s.district === district));
  const m = matchName(q, pool, (s) => s.subDistrict);
  if ((m.kind === 'exact' || m.kind === 'partial') && m.matches.length === 1) return { ok: true, sub: m.matches[0] };
  if (m.matches.length > 1 && m.kind !== 'fuzzy') {
    return { ok: false, ambiguous: true, error: `"${q}" matches more than one sub-district. Add a district or state.`, options: m.matches.slice(0, 10).map((s) => `${s.subDistrict}, ${s.district} (${s.state})`) };
  }
  return { ok: false, error: `No sub-district called "${q}" in that area`, suggestions: m.matches.slice(0, 6).map((s) => `${s.subDistrict}, ${s.district} (${s.state})`) };
}

/** Turns the common filter arguments into a list of centres plus a readable scope. */
function applyFilters(args, data) {
  let code = null;
  let districtName = null;
  const scope = [];
  const notes = [];
  let list = data.centres;

  if (args.state) {
    const r = resolveState(args.state, data);
    if (!r.ok) return r;
    code = r.state.code;
    scope.unshift(r.state.name);
    list = list.filter((c) => c.stateCode === code);
  }
  if (args.district) {
    const r = resolveDistrict(args.district, data, code);
    if (!r.ok) return r;
    code = r.district.code;
    districtName = r.district.district;
    scope.length = 0;
    scope.push(r.district.state, r.district.district);
    list = data.centres.filter((c) => c.stateCode === code && c.district === districtName);
    if (norm(args.district) !== norm(districtName)) notes.push(`"${args.district}" was matched to district "${districtName}".`);
  }
  if (args.sub_district) {
    const r = resolveSub(args.sub_district, data, code, districtName);
    if (!r.ok) return r;
    scope.length = 0;
    scope.push(r.sub.state, r.sub.district, r.sub.subDistrict);
    list = data.centres.filter((c) => c.stateCode === r.sub.code && c.district === r.sub.district && c.subDistrict === r.sub.subDistrict);
  }
  if (args.pincode) {
    const pin = String(args.pincode).replace(/\D/g, '');
    if (!/^\d{6}$/.test(pin)) return { ok: false, error: `"${args.pincode}" is not a 6-digit pincode` };
    scope.push(`pincode ${pin}`);
    list = list.filter((c) => c.pin === pin);
  }
  if (args.operator) {
    const q = norm(args.operator);
    const matched = data.operators.filter((o) => norm(o.name).includes(q));
    if (!matched.length) return { ok: false, error: `No operator matching "${args.operator}"`, suggestions: data.operators.slice(0, 8).map((o) => o.name) };
    const names = new Set(matched.map((o) => o.name));
    list = list.filter((c) => names.has(c.operator));
    scope.push(`operator ${matched.slice(0, 3).map((o) => o.name).join(' / ')}`);
    if (matched.length > 1) notes.push(`Operator matched ${matched.length} names: ${matched.slice(0, 5).map((o) => o.name).join(', ')}.`);
  }
  if (args.service_level) {
    const f = SERVICE[args.service_level];
    if (!f) return { ok: false, error: `service_level must be one of ${Object.keys(SERVICE).join(', ')}` };
    list = list.filter(f);
    scope.push(SERVICE_TEXT[args.service_level]);
  }
  return { ok: true, centres: list, scope: scope.join(' > ') || 'All India', notes, code, districtName };
}

const fail = (r) => ({ error: r.error, ...(r.ambiguous ? { ambiguous: true } : {}), ...(r.suggestions ? { suggestions: r.suggestions } : {}), ...(r.options ? { options: r.options } : {}) });
const brief = (c) => ({ village: c.village, sub_district: c.subDistrict, district: c.district, state: c.state, pincode: c.pin, operator: c.operator, service_level: c.type });

const levelKey = {
  state: (c) => c.state,
  district: (c) => `${c.state} | ${c.district}`,
  sub_district: (c) => `${c.state} | ${c.district} | ${c.subDistrict}`,
  pincode: (c) => c.pin,
  operator: (c) => c.operator,
};
function groups(list, level) {
  const m = new Map();
  for (const c of list) {
    const k = levelKey[level](c);
    (m.get(k) ?? m.set(k, []).get(k)).push(c);
  }
  return [...m].map(([name, cs]) => ({
    name,
    centres: cs.length,
    enrolment_centres: cs.filter(isEnrol).length,
    demographic_only_centres: cs.filter((c) => c.type === TYPE_DEMO).length,
    enrolment_share_pct: pct(cs.filter(isEnrol).length, cs.length),
    _list: cs,
  }));
}
const strip = ({ _list, ...rest }) => rest;

const haversine = (a, b, c, d) => {
  const r = Math.PI / 180;
  const h = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};
const centroid = (list) => ({ lat: list.reduce((a, c) => a + c.lat, 0) / list.length, lng: list.reduce((a, c) => a + c.lng, 0) / list.length });

/* ---------- tools ---------- */

const FILTERS = {
  state: { type: 'string', description: 'State or union territory, in English (e.g. "Tamil Nadu") or its code (e.g. "TN").' },
  district: { type: 'string', description: 'District name in English. Add state if the name exists in several states.' },
  sub_district: { type: 'string', description: 'Sub-district (tehsil/taluk/block) name in English.' },
  pincode: { type: 'string', description: '6-digit pincode.' },
  operator: { type: 'string', description: 'Operator or organisation name, partial is fine (e.g. "CSC", "Post").' },
  service_level: {
    type: 'string',
    enum: Object.keys(SERVICE),
    description: 'enrolment = any centre that offers enrolment; demographic_only = only limited demographic updates.',
  },
};
const obj = (properties, required = []) => ({ type: 'object', properties, required });

export const TOOLS = [
  {
    name: 'count_centres',
    description: 'Count listed Aadhaar centres in an area and break them down by service level. Use for "how many centres" questions.',
    input_schema: obj(FILTERS),
    run(args, data) {
      const r = applyFilters(args, data);
      if (!r.ok) return fail(r);
      const l = r.centres;
      const byType = {};
      for (const c of l) byType[c.type] = (byType[c.type] ?? 0) + 1;
      const enrol = l.filter(isEnrol).length;
      return {
        scope: r.scope, total_centres: l.length, centres_offering_enrolment: enrol, enrolment_share_pct: pct(enrol, l.length),
        by_service_level: byType, districts: uniq(l, (c) => `${c.stateCode}|${c.district}`),
        sub_districts: uniq(l, (c) => `${c.stateCode}|${c.district}|${c.subDistrict}`), pincodes: uniq(l, (c) => c.pin), notes: r.notes,
      };
    },
  },
  {
    name: 'rank_areas',
    description: 'Rank states, districts, sub-districts, pincodes or operators by number of centres, number offering enrolment, or enrolment share. Use for "which district has the most/fewest...".',
    input_schema: obj({
      ...FILTERS,
      level: { type: 'string', enum: ['state', 'district', 'sub_district', 'pincode', 'operator'], description: 'What to rank.' },
      metric: { type: 'string', enum: ['centres', 'enrolment_centres', 'demographic_only_centres', 'enrolment_share_pct'], description: 'Default centres.' },
      order: { type: 'string', enum: ['desc', 'asc'], description: 'Default desc (highest first).' },
      limit: { type: 'integer', description: 'How many rows, 1 to 30. Default 10.' },
      min_centres: { type: 'integer', description: 'Ignore areas with fewer centres than this (useful for shares). Default 1.' },
    }, ['level']),
    run(args, data) {
      if (!levelKey[args.level]) return { error: 'level must be state, district, sub_district, pincode or operator' };
      const r = applyFilters(args, data);
      if (!r.ok) return fail(r);
      const metric = args.metric ?? 'centres';
      const min = clip(args.min_centres, 1, 1e6, 1);
      const rows = groups(r.centres, args.level).filter((g) => g.centres >= min);
      const dir = args.order === 'asc' ? 1 : -1;
      rows.sort((a, b) => dir * (a[metric] - b[metric]) || b.centres - a.centres || a.name.localeCompare(b.name));
      return { scope: r.scope, level: args.level, metric, order: args.order ?? 'desc', areas_considered: rows.length, rows: rows.slice(0, clip(args.limit, 1, 30, 10)).map(strip) };
    },
  },
  {
    name: 'areas_without_enrolment',
    description: 'Areas that DO have listed centres but none offering enrolment (only demographic updates). Use for "which areas lack enrolment centres". For areas with no centre at all, use areas_without_centres.',
    input_schema: obj({ ...FILTERS, level: { type: 'string', enum: ['district', 'sub_district', 'pincode'], description: 'Default district.' }, limit: { type: 'integer', description: '1 to 30, default 15.' } }),
    run(args, data) {
      const level = args.level ?? 'district';
      if (!levelKey[level] || level === 'state') return { error: 'level must be district, sub_district or pincode' };
      const r = applyFilters(args, data);
      if (!r.ok) return fail(r);
      const all = groups(r.centres, level);
      const none = all.filter((g) => g.enrolment_centres === 0).sort((a, b) => b.centres - a.centres || a.name.localeCompare(b.name));
      return {
        scope: r.scope, level, areas_with_centres: all.length, areas_with_no_enrolment_centre: none.length, share_pct: pct(none.length, all.length),
        examples: none.slice(0, clip(args.limit, 1, 30, 15)).map((g) => ({ name: g.name, centres_listed: g.centres })),
        note: 'These areas have centres, but every listed centre there offers demographic updates only.',
      };
    },
  },
  {
    name: 'areas_without_centres',
    description: 'Areas (pincodes, districts or sub-districts) that have NO listed Aadhaar centre at all, found by comparing a master list of all areas with the centre list. Use for "which area does not have an Aadhaar centre". Needs the master list; returns available:false if it is not loaded.',
    input_schema: obj({
      state: FILTERS.state, district: FILTERS.district,
      level: { type: 'string', enum: ['pincode', 'district', 'sub_district'], description: 'Default pincode if the master list has pincodes.' },
      limit: { type: 'integer', description: '1 to 30, default 10.' },
    }),
    run(args, data) {
      if (!data.areas) {
        return {
          available: false,
          reason: 'The centre list only contains areas that have at least one centre, so it cannot show areas with none. A master list of all pincodes, districts or sub-districts is needed and is not loaded.',
          alternative: 'areas_without_enrolment can show areas that have centres but none offering enrolment.',
        };
      }
      const a = data.areas;
      const level = args.level ?? (a.pincodes.length ? 'pincode' : a.subDistricts.length ? 'sub_district' : 'district');
      let code = null;
      let scope = 'All India';
      if (args.state) {
        const s = resolveState(args.state, data);
        if (!s.ok) return fail(s);
        code = s.state.code;
        scope = s.state.name;
      }
      let districtQ = null;
      if (args.district) {
        const d = resolveDistrict(args.district, data, code);
        if (!d.ok) return fail(d);
        code = d.district.code;
        districtQ = d.district.district;
        scope = `${d.district.state} > ${d.district.district}`;
      }
      const inScope = (e) => (!code || e.code === code) && (!districtQ || sameName(e.district ?? '', districtQ));
      const coveredDistricts = (c) => data.districts.filter((d) => d.code === c);
      let rows;
      let total;
      if (level === 'pincode') {
        const pool = a.pincodes.filter(inScope);
        total = pool.length;
        const stateCentres = new Map();
        rows = pool
          .filter((p) => !data.byPin.has(p.pin))
          .map((p) => {
            let km = null;
            if (p.lat != null) {
              const cs = stateCentres.get(p.code) ?? stateCentres.set(p.code, data.centres.filter((c) => c.stateCode === p.code)).get(p.code);
              km = cs.length ? Math.min(...cs.map((c) => haversine(p.lat, p.lng, c.lat, c.lng))) : null;
            }
            return { pincode: p.pin, district: p.district, sub_district: p.subDistrict || undefined, state: p.state, km_to_nearest_listed_centre: km == null ? undefined : Math.round(km * 10) / 10 };
          });
      } else if (level === 'district') {
        const pool = a.districts.filter(inScope);
        total = pool.length;
        rows = pool.filter((d) => !coveredDistricts(d.code).some((c) => sameName(c.district, d.district))).map((d) => ({ district: d.district, state: d.state }));
      } else {
        const pool = a.subDistricts.filter(inScope);
        total = pool.length;
        rows = pool
          .filter((s) => !data.subDistricts.some((c) => c.code === s.code && sameName(c.district, s.district) && sameName(c.subDistrict, s.subDistrict)))
          .map((s) => ({ sub_district: s.subDistrict, district: s.district, state: s.state }));
      }
      rows.sort((x, y) => (y.km_to_nearest_listed_centre ?? -1) - (x.km_to_nearest_listed_centre ?? -1));
      const byDistrict = new Map();
      for (const r of rows) byDistrict.set(r.district, (byDistrict.get(r.district) ?? 0) + 1);
      return {
        available: true, scope, level, areas_in_master_list: total, areas_without_a_centre: rows.length, share_pct: pct(rows.length, total),
        districts_with_most_uncovered: [...byDistrict].sort((x, y) => y[1] - x[1]).slice(0, 8).map(([name, n]) => ({ name, uncovered: n })),
        examples: rows.slice(0, clip(args.limit, 1, 30, 10)),
        caveats: [
          'Matched by pincode (exact) or by name (spelling differences between files can wrongly show an area as uncovered).',
          'A pincode without its own centre may still be close to one; km_to_nearest_listed_centre is straight-line distance.',
          `Master list source: ${a.source}.`,
        ],
      };
    },
  },
  {
    name: 'find_centres',
    description: 'List individual centres matching the filters (up to 25) with their location details.',
    input_schema: obj({ ...FILTERS, limit: { type: 'integer', description: '1 to 25, default 10.' } }),
    run(args, data) {
      const r = applyFilters(args, data);
      if (!r.ok) return fail(r);
      return { scope: r.scope, total_matching: r.centres.length, shown: Math.min(r.centres.length, clip(args.limit, 1, 25, 10)), centres: r.centres.slice(0, clip(args.limit, 1, 25, 10)).map(brief) };
    },
  },
  {
    name: 'nearest_centres',
    description: 'Find the closest centres to a place, given a pincode, a village/town name, or coordinates. Distances are straight-line.',
    input_schema: obj({
      pincode: FILTERS.pincode,
      village: { type: 'string', description: 'Village, town or city name in English.' },
      state: FILTERS.state, district: FILTERS.district,
      lat: { type: 'number' }, lng: { type: 'number' },
      service_level: FILTERS.service_level,
      limit: { type: 'integer', description: '1 to 15, default 5.' },
    }),
    run(args, data) {
      const o = resolveOrigin(args, data);
      if (!o.ok) return fail(o);
      const f = args.service_level ? SERVICE[args.service_level] : () => true;
      if (!f) return { error: `service_level must be one of ${Object.keys(SERVICE).join(', ')}` };
      const near = data.centres
        .filter(f)
        .map((c) => ({ c, km: haversine(o.lat, o.lng, c.lat, c.lng) }))
        .sort((a, b) => a.km - b.km)
        .slice(0, clip(args.limit, 1, 15, 5));
      return {
        origin: o.label, origin_is_approximate: !!o.approximate,
        filter: args.service_level ? SERVICE_TEXT[args.service_level] : 'any service level',
        centres: near.map(({ c, km }) => ({ km: Math.round(km * 10) / 10, ...brief(c) })),
        note: 'Distances are straight-line, not road distance.',
      };
    },
  },
  {
    name: 'lookup_pincode',
    description: 'What is known about one pincode: its listed centres, or, if it has none, that fact plus the nearest listed centres.',
    input_schema: obj({ pincode: FILTERS.pincode }, ['pincode']),
    run(args, data) {
      const pin = String(args.pincode ?? '').replace(/\D/g, '');
      if (!/^\d{6}$/.test(pin)) return { error: `"${args.pincode}" is not a 6-digit pincode` };
      const here = data.byPin.get(pin) ?? [];
      const master = data.areas?.pincodes.find((p) => p.pin === pin);
      if (here.length) {
        return { pincode: pin, listed_centres: here.length, offering_enrolment: here.filter(isEnrol).length, district: here[0].district, state: here[0].state, centres: here.slice(0, 10).map(brief) };
      }
      const near = TOOLS.find((t) => t.name === 'nearest_centres').run({ pincode: pin, limit: 3 }, data);
      return {
        pincode: pin, listed_centres: 0,
        in_master_list: data.areas ? !!master : 'master list not loaded',
        ...(master ? { district: master.district, state: master.state } : {}),
        statement: data.areas && !master ? 'This pincode is not in the master list or the centre list.' : 'No centre is listed in this pincode.',
        nearest: near.error ? undefined : near,
      };
    },
  },
  {
    name: 'update_activity',
    description: 'Aadhaar UPDATE activity in 2025 (biometric and demographic update counts) for India, one state or one pincode, with the number of listed centres and an even-split estimate of updates per centre. The source is per pincode, so there is no district, sub-district or true per-centre figure. Use for "how many updates", "how busy is", "load per centre".',
    input_schema: obj({ state: FILTERS.state, pincode: FILTERS.pincode }),
    run(args, data) {
      const A = data.activity;
      if (!A) return { available: false, reason: 'Update activity data is not loaded (run npm run activity).' };
      if (args.district || args.sub_district) {
        return { error: 'Update activity is only available by state and by pincode, not by district or sub-district. Ask for a state or a pincode.' };
      }
      const M = A.manifest;
      const empty = M.quality.emptyMonths;
      const common = {
        year: M.year,
        months_with_no_data_at_all: empty,
        caveats: [
          'These are counts of updates (biometric and demographic) from pincode-level files, not enrolments, and not waiting times or rejections.',
          'Per-centre figures divide a pincode total evenly across its listed centres. They are estimates of load, not counted transactions.',
        ],
      };
      const sumA = (a) => a.reduce((x, y) => x + y, 0);
      const gaps = (st) => [
        ...(st.biometricMissing ? ['The biometric source file has almost no rows for this state, so totals here are demographic only and not comparable with other states.'] : []),
        ...(st.demographicMissing ? ['The demographic source file has almost no rows for this state, so totals here are biometric only and not comparable with other states.'] : []),
      ];

      if (args.pincode) {
        const pin = String(args.pincode).replace(/\D/g, '');
        if (!/^\d{6}$/.test(pin)) return { error: `"${args.pincode}" is not a 6-digit pincode` };
        const here = data.byPin.get(pin) ?? [];
        const r = A.pins.get(pin);
        if (!r) return { ...common, pincode: pin, activity_recorded: false, listed_centres: here.length, statement: 'No update activity is recorded for this pincode in the 2025 files.' };
        const bio = sumA(r.mb), demo = sumA(r.md);
        const total = bio + demo;
        const enrol = here.filter(isEnrol).length;
        const st = M.states.find((x) => x.code === r.code);
        let flag = null;
        if (!here.length) flag = 'No listed centre in this pincode, although people there had updates recorded. They may be served by a centre in a neighbouring pincode.';
        else if (enrol === 0 && bio > 0) flag = 'Biometric updates were recorded here but every listed centre in this pincode offers demographic updates only.';
        else if (total / here.length >= M.highLoadThresholdPerCentre) flag = `Estimated load per centre is in the top 5% nationally (threshold ${M.highLoadThresholdPerCentre.toLocaleString('en-IN')} updates per centre).`;
        const months = {};
        const MN = M.months;
        r.mb.forEach((v, i) => { if (!empty.biometric.includes(MN[i]) || !empty.demographic.includes(MN[i])) months[MN[i]] = { biometric: v, demographic: r.md[i] }; });
        return {
          ...common, pincode: pin, state: st?.name, listed_centres: here.length, centres_offering_enrolment: enrol,
          biometric_updates: bio, biometric_age_5_17: r.b5, biometric_age_17_plus: r.b17,
          demographic_updates: demo, demographic_age_5_17: r.d5, demographic_age_17_plus: r.d17,
          total_updates: total, estimated_updates_per_centre: here.length ? Math.round(total / here.length) : null,
          flag, monthly: months, ...(st ? { data_gaps: gaps(st) } : {}),
        };
      }

      if (args.state) {
        const rs = resolveState(args.state, data);
        if (!rs.ok) return fail(rs);
        const st = M.states.find((x) => x.code === rs.state.code);
        if (!st) return { error: `No activity data for ${rs.state.name}` };
        return {
          ...common, scope: st.name, listed_centres: st.centres, pincodes_with_activity: st.activePincodes,
          pincodes_with_activity_but_no_listed_centre: st.pincodesWithoutCentre, share_of_updates_in_pincodes_without_centre_pct: st.shareOfVolumeWithoutCentre,
          pincodes_with_biometric_updates_but_no_enrolment_centre: st.pincodesBiometricDemandButNoEnrolmentCentre,
          pincodes_in_top_5_pct_load_per_centre: st.highLoadPincodes,
          biometric_updates: st.biometric, demographic_updates: st.demographic, total_updates: st.total, estimated_updates_per_centre: st.updatesPerCentre,
          population_2011: st.population2011, updates_per_1000_people_2011: st.updatesPer1000People2011, centres_per_lakh_people_2011: st.centresPerLakhPeople2011,
          population_basis: st.perCapitaBasis, data_gaps: gaps(st),
          ...(st.population2011 ? { population_note: 'Population is from Census 2011 and is now out of date; use it to compare states, not as a current rate.' } : {}),
        };
      }
      return {
        ...common, scope: 'All India', listed_centres: data.manifest.totals.centres, pincodes_with_activity: M.totals.activePincodes,
        pincodes_with_activity_but_no_listed_centre: M.totals.pincodesWithoutCentre, updates_in_pincodes_without_centre: M.totals.volumeInPincodesWithoutCentre,
        biometric_updates: M.totals.biometric, demographic_updates: M.totals.demographic, total_updates: M.totals.biometric + M.totals.demographic,
        data_gaps: M.quality.statesWithMissingSourceData.map((x) => `${x.name}: ${x.missing} source rows are almost entirely missing`),
      };
    },
  },
  {
    name: 'rank_activity',
    description: 'Rank states or pincodes by 2025 update activity: total, biometric, demographic, estimated updates per centre, updates per 1,000 people (states only, Census 2011), or share of updates in pincodes with no listed centre (states only). Use for "which state/pincode is busiest", "most overloaded centres", "pincodes with activity but no centre".',
    input_schema: obj({
      level: { type: 'string', enum: ['state', 'pincode'], description: 'What to rank.' },
      metric: { type: 'string', enum: ['total_updates', 'biometric_updates', 'demographic_updates', 'updates_per_centre', 'updates_per_1000_people_2011', 'share_without_centre_pct'], description: 'Default total_updates. For pincodes only the first four apply.' },
      state: FILTERS.state,
      order: { type: 'string', enum: ['desc', 'asc'], description: 'Default desc (highest first).' },
      only_pincodes_without_centre: { type: 'boolean', description: 'Pincode level only: list pincodes that have update activity but no listed centre, ranked by total updates.' },
      limit: { type: 'integer', description: '1 to 30, default 10.' },
    }, ['level']),
    run(args, data) {
      const A = data.activity;
      if (!A) return { available: false, reason: 'Update activity data is not loaded (run npm run activity).' };
      const M = A.manifest;
      const dir = args.order === 'asc' ? 1 : -1;
      const limit = clip(args.limit, 1, 30, 10);
      const metric = args.metric ?? 'total_updates';
      const caveat = 'Per-centre figures divide a pincode total evenly across its listed centres; they are estimates. Update counts come from 2025 pincode-level files.';

      if (args.level === 'state') {
        const key = { total_updates: 'total', biometric_updates: 'biometric', demographic_updates: 'demographic', updates_per_centre: 'updatesPerCentre', updates_per_1000_people_2011: 'updatesPer1000People2011', share_without_centre_pct: 'shareOfVolumeWithoutCentre' }[metric];
        if (!key) return { error: 'metric must be one of total_updates, biometric_updates, demographic_updates, updates_per_centre, updates_per_1000_people_2011, share_without_centre_pct' };
        const excluded = [];
        let rows = M.states.filter((s) => {
          const bad = metric === 'biometric_updates' ? s.biometricMissing : metric === 'demographic_updates' ? s.demographicMissing
            : metric === 'share_without_centre_pct' ? false : s.biometricMissing || s.demographicMissing;
          if (bad) excluded.push(s.name);
          return !bad && s[key] != null;
        });
        rows.sort((a, b) => dir * (a[key] - b[key]) || a.name.localeCompare(b.name));
        return {
          level: 'state', metric, order: args.order ?? 'desc', states_ranked: rows.length,
          excluded_for_incomplete_source_data: excluded,
          rows: rows.slice(0, limit).map((s) => ({ state: s.name, value: s[key], listed_centres: s.centres, total_updates: s.total })),
          caveat, ...(metric === 'updates_per_1000_people_2011' ? { population_note: 'Population is from Census 2011; Andhra Pradesh+Telangana and Jammu & Kashmir+Ladakh share one combined figure.' } : {}),
        };
      }
      if (args.level !== 'pincode') return { error: 'level must be state or pincode' };
      let code = null, scope = 'All India';
      if (args.state) {
        const rs = resolveState(args.state, data);
        if (!rs.ok) return fail(rs);
        code = rs.state.code; scope = rs.state.name;
      }
      const sumA = (a) => a.reduce((x, y) => x + y, 0);
      let rows = [];
      for (const [pin, r] of A.pins) {
        if (code && r.code !== code) continue;
        const cs = data.byPin.get(pin) ?? [];
        const bio = sumA(r.mb), demo = sumA(r.md), total = bio + demo;
        rows.push({ pincode: pin, state: data.states.find((s) => s.code === r.code)?.name ?? r.code, listed_centres: cs.length, biometric_updates: bio, demographic_updates: demo, total_updates: total, estimated_updates_per_centre: cs.length ? Math.round(total / cs.length) : null });
      }
      if (args.only_pincodes_without_centre) {
        rows = rows.filter((r) => r.listed_centres === 0);
        rows.sort((a, b) => b.total_updates - a.total_updates);
        return { level: 'pincode', scope, filter: 'update activity but no listed centre in the pincode', pincodes_matching: rows.length, rows: rows.slice(0, limit), caveat: 'These pincodes may be served by centres in neighbouring pincodes; the data cannot say. Matched by exact pincode.' };
      }
      const pkey = { total_updates: 'total_updates', biometric_updates: 'biometric_updates', demographic_updates: 'demographic_updates', updates_per_centre: 'estimated_updates_per_centre' }[metric];
      if (!pkey) return { error: 'For pincodes, metric must be total_updates, biometric_updates, demographic_updates or updates_per_centre' };
      rows = rows.filter((r) => r[pkey] != null);
      rows.sort((a, b) => dir * (a[pkey] - b[pkey]) || a.pincode.localeCompare(b.pincode));
      const stateRow = code ? M.states.find((s) => s.code === code) : null;
      return {
        level: 'pincode', scope, metric, order: args.order ?? 'desc', pincodes_ranked: rows.length, rows: rows.slice(0, limit), caveat,
        ...(stateRow && (stateRow.biometricMissing || stateRow.demographicMissing) ? { data_gap: 'This state is missing most rows in one of the two source files, so its totals are partial.' } : {}),
      };
    },
  },
  {
    name: 'data_quality',
    description: 'Describe the data behind the answers: source, size, cleaning done, and what is not available. Use when asked how reliable or complete the data is.',
    input_schema: obj({}),
    run(_args, data) {
      const m = data.manifest;
      return {
        source: m.source, generated: m.generatedAt, centres: m.totals.centres, states_and_uts: m.totals.states, districts: m.totals.districts,
        cleaning: m.quality, master_area_list_loaded: !!data.areas,
        update_activity: data.activity ? {
          loaded: true, year: data.activity.manifest.year, months_with_no_data_at_all: data.activity.manifest.quality.emptyMonths,
          states_with_missing_source_data: data.activity.manifest.quality.statesWithMissingSourceData,
          note: 'Counts are per pincode, not per centre. The 2026 files supplied are random values and are not loaded.',
          census_2011_loaded: data.activity.manifest.quality.censusLoaded,
        } : { loaded: false },
        not_available: ['enrolment counts', 'per-centre transaction counts', 'waiting times', 'rejection rates', 'anomaly flags', 'forecasts', 'current population (only Census 2011 at state level)', 'activity by district or sub-district', ...(data.activity ? [] : ['update activity'])],
      };
    },
  },
];

function resolveOrigin(args, data) {
  if (Number.isFinite(args.lat) && Number.isFinite(args.lng)) return { ok: true, lat: args.lat, lng: args.lng, label: `coordinates ${args.lat}, ${args.lng}` };
  if (args.pincode) {
    const pin = String(args.pincode).replace(/\D/g, '');
    if (!/^\d{6}$/.test(pin)) return { ok: false, error: `"${args.pincode}" is not a 6-digit pincode` };
    const here = data.byPin.get(pin);
    if (here?.length) return { ok: true, ...centroid(here), label: `pincode ${pin} (centre of ${here.length} listed centre${here.length > 1 ? 's' : ''})` };
    const m = data.areas?.pincodes.find((p) => p.pin === pin && p.lat != null);
    if (m) return { ok: true, lat: m.lat, lng: m.lng, label: `pincode ${pin} (location from the master list)` };
    const near = data.centres.filter((c) => c.pin.slice(0, 3) === pin.slice(0, 3));
    if (near.length) return { ok: true, ...centroid(near), approximate: true, label: `pincode ${pin} has no listed centre; using the middle of pincodes starting ${pin.slice(0, 3)} (approximate)` };
    return { ok: false, error: `Cannot locate pincode ${pin}: no centre is listed there or nearby in the data. Ask for a village name or coordinates.` };
  }
  if (args.village) {
    const scope = applyFilters({ state: args.state, district: args.district }, data);
    if (!scope.ok) return scope;
    const q = norm(args.village);
    let hits = scope.centres.filter((c) => norm(c.village) === q);
    let approximate = false;
    if (!hits.length) {
      hits = scope.centres.filter((c) => norm(c.village).includes(q));
      approximate = hits.length > 0;
    }
    if (!hits.length) return { ok: false, error: `No village or town called "${args.village}" in the centre list. Try a pincode, or the district name.` };
    const places = [...new Set(hits.map((c) => `${c.village}, ${c.district} (${c.state})`))];
    if (places.length > 1 && new Set(hits.map((c) => `${c.stateCode}|${c.district}`)).size > 1) {
      return { ok: false, ambiguous: true, error: `"${args.village}" exists in several districts. Ask which one.`, options: places.slice(0, 10) };
    }
    return { ok: true, ...centroid(hits), approximate, label: `${places[0]}${approximate ? ' (partial name match)' : ''}` };
  }
  return { ok: false, error: 'Give a pincode, a village or town name, or coordinates.' };
}

import { DIAG_TOOLS } from './diagnosis.mjs';
const ALL_TOOLS = [...TOOLS, ...DIAG_TOOLS];
export const TOOL_DEFS = ALL_TOOLS.map(({ name, description, input_schema }) => ({ name, description, input_schema }));

export function executeTool(name, args, data) {
  const tool = ALL_TOOLS.find((t) => t.name === name);
  if (!tool) return { error: `Unknown tool ${name}` };
  if (args && typeof args === 'object' && args._invalid_arguments !== undefined) {
    return { error: 'The tool arguments were not valid JSON. Call the tool again with valid JSON arguments.' };
  }
  try {
    if (DIAG_TOOLS.includes(tool) && !data.diagnosis) return { error: 'District diagnosis data is not loaded on the server (public/data/diagnosis missing).' };
    return tool.run(args && typeof args === 'object' ? args : {}, data, data.diagnosis);
  } catch (e) {
    return { error: `Tool failed: ${e.message}` };
  }
}
