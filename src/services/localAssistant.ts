import { diagnosisApi } from '@/services/diagnosisApi';
import { norm, searchAll, stateSlug } from '@/services/searchIndex';
import type { AgentReply } from '@/services/agent';
import { buildRootCause, focusOf } from '@/services/rootCause';
import type { IndexRow } from '@/types/diagnosis';

/**
 * Answers from the built diagnosis files in the browser, so "Ask Nidaan" works without any server.
 * It only reports numbers that are in the data and keeps estimates labelled as estimates.
 */
const n = (v: unknown) => (typeof v === 'number' && isFinite(v) ? v.toLocaleString('en-IN', { maximumFractionDigits: 0 }) : 'not available');
const d1 = (v: unknown) => (typeof v === 'number' && isFinite(v) ? v.toFixed(1) : 'n/a');
const pct = (v: unknown) => (typeof v === 'number' ? `${v > 0 ? '+' : ''}${v.toFixed(0)}%` : 'n/a');
const cap = (s: string) => s.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());
const has = (q: string, ...w: string[]) => w.some((x) => q.includes(x));

function findState(q: string, idx: IndexRow[]): string | null {
  const names = [...new Set(idx.map((r) => r.state))].sort((a, b) => b.length - a.length);
  const qn = ` ${q} `;
  for (const s of names) if (qn.includes(` ${norm(s)} `)) return s;
  return null;
}
function findDistrict(q: string, idx: IndexRow[], state: string | null): IndexRow | null {
  const qn = ` ${q} `; let best: IndexRow | null = null;
  for (const r of idx) {
    const dn = norm(r.district); if (dn.length < 3 || !qn.includes(` ${dn} `)) continue;
    if (state && r.state !== state && idx.some((x) => x.state === state && norm(x.district) === dn)) continue;
    if (!best || dn.length > norm(best.district).length) best = r;
  }
  return best;
}
const pageDistrict = (page: string, idx: IndexRow[]) => {
  const m = page.match(/\/diagnosis\/([^/?]+)$/); if (!m) return null;
  return idx.find((r) => r.key === decodeURIComponent(m[1])) ?? null;
};


/** Telugu / Hindi words and state names mapped to English so spoken questions in those languages work. */
const TRANSLATE: [string, string][] = [
  ['ఆంధ్రప్రదేశ్', ' andhra pradesh '], ['ఆంధ్ర ప్రదేశ్', ' andhra pradesh '], ['ఆంధ్ర', ' andhra pradesh '], ['తెలంగాణ', ' telangana '], ['తమిళనాడు', ' tamil nadu '], ['కర్ణాటక', ' karnataka '], ['కేరళ', ' kerala '], ['మహారాష్ట్ర', ' maharashtra '], ['ఒడిశా', ' odisha '],
  ['आंध्र प्रदेश', ' andhra pradesh '], ['तेलंगाना', ' telangana '], ['तमिलनाडु', ' tamil nadu '], ['कर्नाटक', ' karnataka '], ['केरल', ' kerala '], ['महाराष्ट्र', ' maharashtra '], ['उत्तर प्रदेश', ' uttar pradesh '], ['मध्य प्रदेश', ' madhya pradesh '], ['बिहार', ' bihar '], ['राजस्थान', ' rajasthan '], ['गुजरात', ' gujarat '], ['पश्चिम बंगाल', ' west bengal '], ['दिल्ली', ' delhi '], ['ओडिशा', ' odisha '], ['पंजाब', ' punjab '], ['हरियाणा', ' haryana '],
  ['ఆధార్', ' aadhaar '], ['आधार', ' aadhaar '], ['హోల్డర్స్', ' holders '], ['హోల్డర్', ' holders '], ['హోల్డర్లు', ' holders '], ['धारक', ' holders '], ['होल्डर', ' holders '], ['ఎంత మంది', ' how many '], ['ఎంత', ' how many '], ['कितने', ' how many '], ['कितना', ' how many '],
  ['జనాభా', ' population '], ['जनसंख्या', ' population '], ['ప్రమాదం', ' risk '], ['రిస్క్', ' risk '], ['जोखिम', ' risk '], ['జిల్లా', ' district '], ['జిల్లాలు', ' districts '], ['जिला', ' district '], ['जिले', ' districts '], ['పిన్', ' pin '], ['పిన్‌కోడ్', ' pincode '], ['पिन', ' pin '],
];
const ABBR: Record<string, string> = { ap: 'andhra pradesh', tn: 'tamil nadu', mp: 'madhya pradesh', wb: 'west bengal', hp: 'himachal pradesh', jk: 'jammu and kashmir', ts: 'telangana', kl: 'kerala', mh: 'maharashtra', gj: 'gujarat', rj: 'rajasthan', br: 'bihar', pb: 'punjab', hr: 'haryana', cg: 'chhattisgarh', jh: 'jharkhand', uk: 'uttarakhand', ka: 'karnataka', od: 'odisha' };
const NOISE = /\b(ok|okay|hey|hello|hi|please|nidaan|nidhan|nidan|nidana|nithan|assistant|tell me|believe what i am asking)\b/g;

function prepare(raw: string): string {
  let t = raw; for (const [a, b] of TRANSLATE) if (t.includes(a)) t = t.split(a).join(b);
  t = t.replace(/\bUP\b/g, ' uttar pradesh ').replace(/\bUK\b/g, ' uttarakhand ');
  t = norm(t).replace(NOISE, ' ').replace(/\s+/g, ' ').trim();
  return t.split(' ').map((w) => ABBR[w] ?? w).join(' ');
}

export const HELP = [
  'Tell me a district, for example “How many people and Aadhaar holders are in Chittoor?”',
  'Top 5 high-priority districts in Karnataka',
  'Which districts need a new-enrolment review?',
  'Biometric updates in Nellore',
  'Which pincodes need attention in Namchi?',
];

export async function askLocal(question: string, pathname: string): Promise<AgentReply | null> {
  const idx = await diagnosisApi.index(); const q = prepare(question); const trace: AgentReply['trace'] = [];
  const log = (tool: string, input: Record<string, unknown>) => trace.push({ tool, input, ok: true, preview: '' });
  const state = findState(q, idx);
  let dist = findDistrict(q, idx, state);
  if (!dist) {
    // partial or misspelt names ("nellore", "chitoor"): each word of the question against district names. Word-start matches only, or typos for long words,
    // and never a match inside another word ("much" must not find "Neemuch").
    const stop = new Set(['what', 'which', 'tell', 'about', 'show', 'give', 'many', 'much', 'people', 'population', 'aadhaar', 'holders', 'holder', 'biometric', 'demographic', 'updates', 'update', 'pincodes', 'pincode', 'district', 'districts', 'enrolment', 'enrolments', 'forecast', 'centres', 'summary', 'there', 'were', 'need', 'attention', 'review', 'high', 'priority', 'risk', 'critical', 'highest', 'lowest', 'state', 'states', 'india', 'total', 'number', 'count', 'list', 'with', 'from', 'have', 'does', 'this', 'that', 'portals']);
    for (const w of q.split(' ').filter((x) => x.length >= 4 && !stop.has(x))) {
      const hit = searchAll(w, idx, null, 3).find((h) => h.kind === 'district' && (h.score >= 60 || (h.score === 30 && w.length >= 6)) && (!state || h.sub === state));
      if (hit) { dist = idx.find((r) => r.key === decodeURIComponent(hit.to.replace('/diagnosis/', ''))) ?? null; if (dist) break; }
    }
  }
  const here = pageDistrict(pathname, idx);
  if (!dist && !state && here && has(q, 'this', 'here', 'it ', 'district')) dist = here;
  if (!dist && /^(hi|hello|hey|help)\b/.test(q)) return { answer: 'Hello. I answer from the built district data. Try:\n• ' + HELP.join('\n• '), trace };

  // ---- a PIN code in the question: use its district, answer for that PIN
  const pinM = q.match(/\b(\d{6})\b/);
  if (pinM) {
    const pins = await diagnosisApi.pinIndex(); const dk = pins[pinM[1]];
    if (dk) { const dos = await diagnosisApi.district(dk); log('root_cause_report', { pin: pinM[1], district: dos.district }); return { trace, answer: buildRootCause(dos, { focus: focusOf(q), pin: pinM[1] }) }; }
    return { trace, answer: `PIN ${pinM[1]} is not in the activity data, so I cannot report on it. Try the district name.` };
  }

  // ---- one district
  if (dist) {
    if (/\b(why|reason|cause|root|investigat|explain|report|backward|camp|mbu|mandatory)\b/.test(q) && !has(q, 'how many', 'holders')) {
      const dos = await diagnosisApi.district(dist.key); log('root_cause_report', { district: dist.district, state: dist.state });
      return { trace, answer: buildRootCause(dos, { focus: focusOf(q) }) };
    }
    const dos = await diagnosisApi.district(dist.key); log('district_dossier', { district: dist.district, state: dist.state });
    const p: any = dos.population ?? {}, hf = p.holders_formula, er: any = dos.enrolment_review ?? {}, bio: any = dos.biometric, dm: any = dos.demographic, pc: any = dos.pincodes, dc: any = dos.dcri ?? {};
    const head = `${dist.district}, ${dist.state}`;
    if (has(q, 'holder', 'population', 'people', 'how many', 'resident') && !has(q, 'pin', 'centre', 'center', 'anomal', 'drop', 'school', 'biometric', 'demographic', 'enrol')) {
      return { trace, answer: `${head}\n• Estimated population 2025: ${n(p.estimated_2025_population)} (an estimate for rural villages and census towns only; city areas are missing).\n• Aadhaar holders by your formula (population + new enrolments): ${hf?.available ? `${n(hf.estimated_holders)} = ${n(hf.population_2025_estimate)} + ${n(hf.new_enrolments_total)}. This is a derived estimate, not a UIDAI count.` : 'not available'}\n• UIDAI publishes holders only by state: ${p.state ? `${p.state.name} ${n(p.state.aadhaar_holders_estimated_live)} for a projected ${n(p.state.projected_population_2025)} people (${p.state.penetration_pct}% as of ${p.state.as_of})` : 'n/a'}.` };
    }
    if (has(q, 'fake', 'fraud', 'enrol', 'suspicious', 'duplicate')) {
      const e = er.enrolments ?? {}, r = er.per_1000 ?? {};
      return { trace, answer: `${head}: new-enrolment review level is ${cap(er.level ?? 'not assessed')}.\n• New enrolments in the last 12 months: ${n(e.total)} (0–5: ${n(e.age_0_5)}, 5–17: ${n(e.age_5_17)}, 18+: ${n(e.age_18_plus)}).\n• Per 1,000 estimated people: ${d1(r.total_per_1000_estimated_population)}; adults per 1,000: ${d1(r.age_18_plus_per_1000_estimated_population)}.\n• Flags: ${(er.flags ?? []).length ? er.flags.map(cap).join(', ') : 'none'}.\n\nThis is a review-queue signal, not a finding of fake Aadhaars. Proving that needs UIDAI's own de-duplication and rejection records, which are not in the data.` };
    }
    if (has(q, 'biometric')) {
      if (!bio?.available) return { trace, answer: `No biometric update records link to ${head}.` };
      return { trace, answer: `${head}, biometric updates over the last 12 months:\n• Ages 5–17: ${n(bio.bio_5_17)}; ages 17+: ${n(bio.bio_17_plus)}.\n• 5–17 per 1,000 people: ${bio.per_1000_estimated_population?.age_5_17 == null ? 'not shown' : d1(bio.per_1000_estimated_population.age_5_17)}; year on year ${pct(bio.yoy_same_months_pct)}.\n${bio.incomplete_source ? '\nThis state\'s source sheet is cut at Excel\'s row limit, so these are lower bounds.' : '\nThe 5–17 band mixes mandatory child updates with others, so a low rate is a place to look, not proof of a gap.'}` };
    }
    if (has(q, 'demographic', 'address', 'name change', 'mobile')) {
      if (!dm?.available) return { trace, answer: `No demographic update records link to ${head}.` };
      return { trace, answer: `${head}, demographic updates over the last 12 months:\n• Ages 5–17: ${n(dm.demo_5_17)}; ages 17+: ${n(dm.demo_17_plus)}.\n• 17+ per 1,000 people: ${dm.per_1000_estimated_population?.age_17_plus == null ? 'not shown' : d1(dm.per_1000_estimated_population.age_17_plus)}; year on year ${pct(dm.yoy_same_months_pct)}.\n${dm.incomplete_source ? '\nThis state\'s source sheet is cut at Excel\'s row limit, so these are lower bounds.' : '\nHigh rates can come from migration, marriage, document corrections or campaigns.'}` };
    }
    if (has(q, 'pin')) {
      const hi = (pc?.rows ?? []).filter((r: any) => r.status === 'HIGH_PRIORITY' || r.status === 'REVIEW');
      const mvd = (pc?.rows ?? []).filter((r: any) => r.status === 'RECORDS_MOVED');
      return { trace, answer: `${head}: ${pc?.pins_total ?? 0} active PINs; ${pc?.high_priority ?? 0} high priority and ${pc?.review ?? 0} to review.${mvd.length ? ` ${mvd.length} more fell only because their records moved to other districts (${[...new Set(mvd.flatMap((r: any) => (r.moved?.to ?? []).map((t: any) => t.district)))].slice(0, 3).join(', ')}): a re-mapping, not lost access.` : ''}${hi.length ? '\n' + hi.slice(0, 6).map((r: any) => `• ${r.pin}: ${pct(r.change_pct)} against its 3-month mean (${n(r.last)} vs ${n(r.trailing_3m_mean)}), ${r.centres} centres`).join('\n') : ''}\nA PIN is flagged only if it fell at least 10 points more than India did.` };
    }
    if (has(q, 'centre', 'center')) return { trace, answer: `${head} has ${dist.centres ?? 0} listed Aadhaar centres across ${pc?.pins_total ?? 'n/a'} active PINs.` };
    if (has(q, 'forecast', 'predict', 'demand', 'next month')) {
      const f: any = dos.forecast; const nx = f?.forecast?.[0];
      return { trace, answer: nx ? `${head}: forecast for ${nx.month} is about ${n(nx.forecast)} updates (80% range ${n(nx.lo80)}–${n(nx.hi80)}), ${pct(nx.change_vs_trailing_3m_pct)} against the last three months; chance of a fall of 25% or more: ${(nx.p_drop_25pct * 100).toFixed(0)}%.` : `No forecast is available for ${head}.` };
    }
    if (has(q, 'recommend', 'action', 'what should', 'suggest')) {
      const rs = (dos.recommendations as any[]).slice(0, 3);
      return { trace, answer: `${head}, suggested next steps (hypotheses for a person to decide, not verdicts):\n` + rs.map((r, i) => `${i + 1}. ${r.title}: ${r.recommended_action}`).join('\n') };
    }
    // default: summary
    return { trace, answer: `${head}\n• Priority: ${cap(dist.tier ?? 'not ranked')} (DCRI ${d1(dc.score)}), rank ${dist.rank ?? 'n/a'} of ${idx.filter((r) => r.rank != null).length}, ${dist.rank_in_state ?? 'n/a'} in the state. Main drivers: ${(dc.drivers ?? []).map(cap).join(', ') || 'none stand out'}.\n• Population 2025 (est.): ${n(p.estimated_2025_population)}; Aadhaar holders (est. by your formula): ${hf?.available ? n(hf.estimated_holders) : 'n/a'}.\n• New-enrolment review: ${cap(er.level ?? 'not assessed')}. PINs to look at: ${pc?.high_priority ?? 0}. Centres: ${dist.centres ?? 0}.\n• Top suggestion: ${(dos.recommendations as any[])[0]?.title ?? 'none'}.\nThe DCRI says where to look first; it is not a measure of Aadhaar coverage. Ask about population, holders, enrolment review, biometric, demographic, pincodes or forecast.` };
  }

  // ---- state or India level
  const scope = state ? idx.filter((r) => r.state === state) : idx; const where = state ?? 'India'; const ranked = scope.filter((r) => r.rank != null);
  const tc = (t: string) => scope.filter((r) => r.tier === t).length;
  const k = (() => { const m = q.match(/\b(?:top|first|worst|highest)\s*(\d{1,2})\b/) ?? q.match(/\b(\d{1,2})\b/); return m ? Math.min(+m[1], 15) : 5; })();
  const incomplete = scope.some((r) => r.rank == null);
  const list = (rows: IndexRow[]) => rows.map((r, i) => `${i + 1}. ${r.district}${state ? '' : ', ' + r.state}: ${cap(r.tier ?? '')}, DCRI ${d1(r.dcri)}`).join('\n');

  if (has(q, 'holder', 'aadhaar holders') || (has(q, 'population', 'people') && has(q, 'how many'))) {
    const pop = scope.reduce((a, r) => a + (r.population_2025_est ?? 0), 0), hold = scope.reduce((a, r) => a + (r.holders_formula ?? 0), 0);
    let pub = '';
    if (state) { const dos: any = await diagnosisApi.district(scope[0].key); const st = dos.population?.state; if (st) pub = `\n• UIDAI's published figure for ${st.name}: about ${n(st.aadhaar_holders_estimated_live)} live Aadhaar holders for a projected ${n(st.projected_population_2025)} people (${st.penetration_pct}%, as of ${st.as_of}). This is the only official holders figure; UIDAI does not publish it by district.`; }
    log('state_totals', { scope: where });
    return { trace, answer: `${where}${state ? '' : ' (all districts)'}:${pub}\n• Sum over its ${scope.length} districts: estimated population 2025 ${n(pop)} (rural villages and census towns only, so cities are under-counted) and ${n(hold)} Aadhaar holders by your formula (population + new enrolments), a derived estimate, not a UIDAI count.\nFor one district, ask for example “Aadhaar holders in ${scope[0].district}”.` };
  }
  if (has(q, 'risk', 'priority', 'critical', 'worst', 'highest', 'rank', 'top', 'high') && !has(q, 'review', 'enrolment')) {
    log('dcri_rank', { scope: where, k });
    if (!ranked.length) return { trace, answer: `${where} has ${scope.length} districts but none can be ranked: the update data for this state is cut at Excel's row limit, so a priority score would be misleading. A full CSV export of the state's update records would fix this.` };
    const hp = tc('CRITICAL') + tc('HIGH');
    const head = `${where}: ${hp} high-priority districts (${tc('CRITICAL')} critical + ${tc('HIGH')} high) of ${ranked.length} ranked; ${tc('MODERATE')} moderate, ${tc('LOW')} low${incomplete ? `; ${scope.length - ranked.length} not ranked because their source data is incomplete` : ''}.`;
    return { trace, answer: head + `\n\nTop ${Math.min(k, ranked.length)} to look at first:\n` + list([...ranked].sort((a, b) => a.rank! - b.rank!).slice(0, k)) + '\n\nPriority is where to look first, not a measure of Aadhaar coverage.' };
  }
  if (has(q, 'review', 'fake', 'suspicious', 'enrolment')) {
    const rows = await diagnosisApi.enrolmentReview(); log('enrolment_review', { scope: where });
    const f = rows.filter((r) => r.level === 'REVIEW' && (!state || r.state === state)).sort((a, b) => (b.per_1000 ?? 0) - (a.per_1000 ?? 0));
    const w = rows.filter((r) => r.level === 'WATCH' && (!state || r.state === state)).length;
    return { trace, answer: `${where}: ${f.length} districts in the new-enrolment review queue and ${w} on watch (a review queue, not a finding of fake Aadhaars).` + (f.length ? '\n' + f.slice(0, k).map((r) => `• ${r.district}${state ? '' : ', ' + r.state}: ${d1(r.per_1000)} new enrolments per 1,000 estimated people; ${r.flags.map(cap).join(', ')}`).join('\n') : '') };
  }
  if (has(q, 'biometric')) {
    const rows = (await diagnosisApi.biometric()).filter((r) => !state || r.state === state); log('biometric', { scope: where });
    const t5 = rows.reduce((a, r) => a + (r.b517 ?? 0), 0), t17 = rows.reduce((a, r) => a + (r.b17p ?? 0), 0), inc = rows.filter((r) => r.incomplete).length;
    return { trace, answer: `${where}, biometric updates in the last 12 complete months: ${n(t5)} for ages 5–17 and ${n(t17)} for 17+.${inc ? ` ${inc} districts are in states whose source sheet is cut at Excel's row limit, so the total is a lower bound.` : ''}\nAsk for one district to see its rate per 1,000 people.` };
  }
  if (has(q, 'demographic', 'address', 'mobile')) {
    const rows = (await diagnosisApi.demographic()).filter((r) => !state || r.state === state); log('demographic', { scope: where });
    const t5 = rows.reduce((a, r) => a + (r.d517 ?? 0), 0), t17 = rows.reduce((a, r) => a + (r.d17p ?? 0), 0), inc = rows.filter((r) => r.incomplete).length;
    return { trace, answer: `${where}, demographic updates in the last 12 complete months: ${n(t5)} for ages 5–17 and ${n(t17)} for 17+.${inc ? ` ${inc} districts are in states whose source sheet is cut at Excel's row limit, so the total is a lower bound.` : ''}` };
  }
  if (has(q, 'pin')) {
    const hp = scope.reduce((a, r) => a + (r.pins_high_priority ?? 0), 0), rv = scope.reduce((a, r) => a + (r.pins_review ?? 0), 0), tot = scope.reduce((a, r) => a + (r.pins_total ?? 0), 0);
    const top = [...scope].sort((a, b) => (b.pins_high_priority ?? 0) - (a.pins_high_priority ?? 0)).slice(0, 5).filter((r) => (r.pins_high_priority ?? 0) > 0);
    return { trace, answer: `${where}: ${n(tot)} active PINs; ${n(hp)} high priority and ${n(rv)} to review.` + (top.length ? '\nMost high-priority PINs: ' + top.map((r) => `${r.district} (${r.pins_high_priority})`).join(', ') + '.' : '') };
  }
  if (has(q, 'centre', 'center')) return { trace, answer: `${where} has ${n(scope.reduce((a, r) => a + (r.centres ?? 0), 0))} listed Aadhaar centres across ${scope.length} districts.` };
  if (state) {
    return { trace, answer: `${state} has ${scope.length} districts: ${tc('CRITICAL')} critical, ${tc('HIGH')} high, ${tc('MODERATE')} moderate and ${tc('LOW')} low priority; ${scope.length - ranked.length} not ranked.\nPopulation of the districts (2025 estimate, rural and census towns only): ${n(scope.reduce((a, r) => a + (r.population_2025_est ?? 0), 0))}.\nYou can ask about its holders, high-risk districts, enrolment review, biometric, demographic or pincodes. Full page: /diagnosis/state/${stateSlug(state)}` };
  }
  return null;
}
