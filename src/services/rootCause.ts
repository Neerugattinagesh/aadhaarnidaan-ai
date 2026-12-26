/**
 * Root-cause report for one district (or one PIN inside it), built only from the district dossier.
 * Follows the 11-part structure: what happened, population, infrastructure, migration, socioeconomic, environment,
 * schemes, MBU and children, root-cause conclusion, recommended action, evidence limitations.
 *
 * Rules kept here:
 *  - nothing is assumed: a condition that cannot be tested is listed as "not testable", never as present or absent;
 *  - hypotheses are shown with an evidence class and the evidence behind it, never with an invented percentage;
 *  - the word "backward" is never used without the indicators and their source;
 *  - estimated demand is kept apart from confirmed outstanding cases; aggregate transactions are not unique people.
 */
import { coverageText, pinCoverage } from '@/utils/pinCoverage';

type Any = any;
export type Focus = 'all' | 'enrolment' | 'biometric' | 'demographic';

const num = (v: unknown) => (typeof v === 'number' && isFinite(v) ? v.toLocaleString('en-IN', { maximumFractionDigits: 0 }) : 'not available');
const dec = (v: unknown, d = 1) => (typeof v === 'number' && isFinite(v) ? v.toFixed(d) : 'n/a');
const pc = (v: number | null | undefined) => (v == null || !isFinite(v) ? 'n/a' : `${v > 0 ? '+' : ''}${v.toFixed(0)}%`);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ml = (m: string) => `${MON[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`;
const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const chg = (cur: number, base: number | null) => (base && base > 0 ? ((cur - base) / base) * 100 : null);
const CAT: Record<Exclude<Focus, 'all'>, { label: string; get: (t: Any) => number | null }> = {
  enrolment: { label: 'New enrolments', get: (t) => (t.enrol_0_5 == null && t.enrol_5_17 == null && t.enrol_18p == null ? null : (t.enrol_0_5 ?? 0) + (t.enrol_5_17 ?? 0) + (t.enrol_18p ?? 0)) },
  biometric: { label: 'Biometric updates', get: (t) => (typeof t.bio === 'number' ? t.bio : null) },
  demographic: { label: 'Demographic updates', get: (t) => (typeof t.demo === 'number' ? t.demo : null) },
};

interface Move { label: string; month: string; cur: number; prev: number | null; sameLY: number | null; avg3: number | null; avg6: number | null; avg12: number | null; vsPrev: number | null; vsLY: number | null; vs3: number | null; vs6: number | null; vs12: number | null; direction: 'INCREASE' | 'DECREASE' | 'STABLE' }

function movement(tl: Any[], cat: Exclude<Focus, 'all'>): Move | null {
  const rows = tl.filter((t) => !t.partial).map((t) => ({ m: t.month as string, v: CAT[cat].get(t) })).filter((r) => r.v != null) as { m: string; v: number }[];
  if (rows.length < 4) return null;
  const cur = rows[rows.length - 1], before = rows.slice(0, -1);
  const ly = before.find((r) => r.m === `${+cur.m.slice(0, 4) - 1}${cur.m.slice(4)}`);
  const avg = (k: number) => (before.length >= k ? mean(before.slice(-k).map((r) => r.v)) : null);
  const avg3 = avg(3), avg6 = avg(6), avg12 = avg(12);
  const vs3 = chg(cur.v, avg3);
  return { label: CAT[cat].label, month: cur.m, cur: cur.v, prev: before[before.length - 1].v, sameLY: ly?.v ?? null, avg3, avg6, avg12,
    vsPrev: chg(cur.v, before[before.length - 1].v), vsLY: ly ? chg(cur.v, ly.v) : null, vs3, vs6: chg(cur.v, avg6), vs12: chg(cur.v, avg12),
    direction: vs3 == null ? 'STABLE' : vs3 <= -10 ? 'DECREASE' : vs3 >= 10 ? 'INCREASE' : 'STABLE' };
}

function evClass(h: Any): string {
  if (h.id === 'DATA' && (h.verdict === 'SUPPORTED' || h.verdict === 'PLAUSIBLE')) return 'Data-quality concern';
  if (h.verdict === 'SUPPORTED') return (h.evidence_completeness ?? 0) >= 0.8 ? 'Strong supporting evidence' : 'Moderate supporting evidence';
  if (h.verdict === 'PLAUSIBLE') return 'Moderate supporting evidence';
  if (h.verdict === 'WEAK') return (h.items ?? []).some((i: Any) => i.available && (i.support ?? 0) > 0) ? 'Weak supporting evidence' : 'Evidence against the hypothesis';
  return 'Insufficient evidence';
}
const RANK: Record<string, number> = { 'Strong supporting evidence': 0, 'Moderate supporting evidence': 1, 'Data-quality concern': 2, 'Weak supporting evidence': 3, 'Evidence against the hypothesis': 4, 'Insufficient evidence': 5 };

export function buildRootCause(d: Any, opts: { focus?: Focus; pin?: string } = {}): string {
  const focus: Focus = opts.focus ?? 'all', pin = opts.pin, out: string[] = [];
  const tl: Any[] = d.timeline ?? [], pop: Any = d.population ?? {}, inf: Any = d.infrastructure ?? {}, im: Any = inf.metrics ?? {}, mb: Any = d.child_mbu ?? {};
  const pins: Any = d.pincodes ?? {}, pinRow: Any = pin ? (pins.rows ?? []).find((r: Any) => r.pin === pin) : null, name = `${d.district}, ${d.state}`;
  const cats = (focus === 'all' ? ['enrolment', 'biometric', 'demographic'] : [focus]) as Exclude<Focus, 'all'>[];
  const moves = cats.map((c) => movement(tl, c)).filter(Boolean) as Move[];
  const lead = moves.find((m) => m.direction !== 'STABLE') ?? moves[0];
  const h = (t: string) => out.push(`\n${t}`);
  out.push(`ROOT-CAUSE REPORT: ${name}${pin ? `, PIN ${pin}` : ''}${focus === 'all' ? '' : ` (${CAT[focus].label.toLowerCase()})`}`);
  if (pin && !pinRow) out.push(`PIN ${pin} has no activity rows in this district's data, so district figures are used throughout.`);

  // 1
  h('1. What happened?');
  if (['Tamil Nadu', 'Uttar Pradesh'].includes(d.state)) out.push('• Caution: the update files for this state are cut at Excel\'s row limit, so update counts below are lower bounds and month-to-month falls may reflect the cut-off, not real activity.');
  if (!moves.length) out.push('• Monthly activity for this district is too short or missing to compare months.');
  for (const m of moves) {
    const dir = m.direction === 'DECREASE' ? 'fell' : m.direction === 'INCREASE' ? 'rose' : 'was broadly steady';
    out.push(`• ${m.label}, ${ml(m.month)} (last complete month): ${num(m.cur)}, which ${dir} (${pc(m.vs3)} against the average of the 3 months before). Previous month ${num(m.prev)} (${pc(m.vsPrev)}); same month last year ${m.sameLY == null ? 'not in the data' : `${num(m.sameLY)} (${pc(m.vsLY)})`}; 6-month average ${num(m.avg6)} (${pc(m.vs6)}); ${m.avg12 != null ? `12-month average ${num(m.avg12)} (${pc(m.vs12)})` : 'fewer than 12 earlier months, so no 12-month comparison'}.`);
  }
  if (pinRow) {
    out.push(`• PIN ${pin} (all activity types together): last complete month ${num(pinRow.last)} against a 3-month mean of ${num(pinRow.trailing_3m_mean)} (${pc(pinRow.change_pct)}); status ${String(pinRow.status).replace(/_/g, ' ').toLowerCase()}; India moved ${pc(pins.national_change_pct)} over the same comparison. 12-month series: ${(pinRow.series ?? []).map((v: number) => num(v)).join(', ')}.`);
  }
  const unusual = (d.anomalies ?? []).filter((a: Any) => a.kind === 'DROP' && a.statistically_unusual).slice(-3);
  if (unusual.length) out.push('• Unusual drops flagged: ' + unusual.map((a: Any) => `${ml(a.month)} ${pc(a.change_pct)} (India ${pc(a.national_change_pct)})`).join('; ') + '.');
  else if ((d.anomalies ?? []).length) out.push('• Some months fell 25% or more, but none was outside this district\'s own normal month-to-month variation.');
  out.push(d.trend?.yoy_change_same_months != null ? `• Same months year on year: ${pc(d.trend.yoy_change_same_months * 100)} against India ${pc(d.trend.yoy_change_same_months * 100 - d.trend.yoy_vs_national_pp)}.` : '• Year-on-year comparison is not available.');
  if (lead?.direction === 'STABLE') out.push('• The latest month is within 10% of the recent average, so there is no clear increase or decrease to explain.');

  // 2
  h('2. Population situation');
  out.push(`• Estimated population 2025: ${num(pop.estimated_2025_population)} (Census 2011 mapped: ${num(pop.census_2011_population_mapped)}). Covers rural villages and census towns only; city populations are not in the data, so the figure is a minimum for urban districts.`);
  out.push(`• Estimated children aged 0–6: ${num(pop.estimated_2025_age_0_6)} (an estimate, not a count). ${pop.population_coverage_vs_secc != null ? `The estimate is ${dec(pop.population_coverage_vs_secc, 2)} times the SECC 2011-12 population.` : ''}`);
  const hf = pop.holders_formula; if (hf) out.push(`• Aadhaar holders by your formula (population estimate + new enrolments): ${num(hf.estimated_holders)}; this is a derived estimate, not a UIDAI district count.`);
  out.push('• Birth rates, a year-by-year population series and the share of residents still without Aadhaar are not in the data, so "already covered" and "eligible but unenrolled" cannot be measured. Population change between months cannot be tested.');
  const er = d.enrolment_review; if (er?.enrolments) out.push(`• New enrolments in the last 12 months: ${num(er.enrolments.total)} (${dec(er.per_1000?.total_per_1000_estimated_population, 1)} per 1,000 estimated residents). Review level: ${String(er.level).replace(/_/g, ' ').toLowerCase()}.`);

  // 3
  h('3. Infrastructure situation');
  const pinRowsAll = pinCoverage(d), activePins = pinRowsAll.active, pinsNoCentre = pinRowsAll.noCentre;
  out.push(`• Listed Aadhaar centres: ${num(im.centres ?? d.headline?.centres)}; ${coverageText(pinRowsAll)} PINs with Aadhaar activity have one${pinRowsAll.partial || !activePins ? '' : ` (${Math.round((pinRowsAll.withCentre / activePins) * 100)}%)`}. Centres per 100,000 mapped residents: ${dec(im.centres_per_100k_mapped_pop, 1)} (national percentile ${dec(im.centres_per_100k_percentile, 0)}).`);
  out.push(`• Network: ${dec(im.network_download_mbps, 0)} Mbps average download, ${im.network_share_tiles_below_10mbps != null ? Math.round(im.network_share_tiles_below_10mbps * 100) + '% of tiles below 10 Mbps' : ''} (national percentile ${dec(im.network_download_percentile, 0)}).`);
  if (im.large_schools != null) out.push(`• Distance: ${num(im.large_schools_far_from_centre)} of ${num(im.large_schools)} large schools are far from a centre, holding ${num(im.students_in_far_large_schools)} students (${im.far_students_share != null ? Math.round(im.far_students_share * 100) + '%' : 'n/a'} of students in large schools).`);
  out.push(`• Operating status, hours, working devices, daily capacity and appointments are not in the supplied files (${inf.centre_data_note ? inf.centre_data_note : 'no centre logs'}). So whether the listed centres are open and have capacity is not known.`);
  if (pin) { const cl = (d.centre_list?.rows ?? []).filter((c: Any) => String(c.pin) === pin); if ((d.centre_list?.rows ?? []).length) out.push(`• Listed centres in PIN ${pin}: ${cl.length}${pinRow?.centres != null ? ` (activity rows say ${pinRow.centres})` : ''}${(d.centre_list?.rows ?? []).length < (d.centre_list?.total ?? 0) ? '; the centre list shown is a sample, so the count may be higher' : ''}.`); }

  // 4
  h('4. Migration situation');
  const mc: Any = d.migration_census;
  if (mc?.available) {
    out.push(`• Census 2011 (historical context only): ${mc.not_born_here_share != null ? Math.round(mc.not_born_here_share * 100) + '% of residents were born elsewhere' : 'birthplace share not available'}; ${num(mc.recent_migrants_per_1000)} per 1,000 had moved in during the previous 9 years${mc.reliability === 'DIRECT' ? '' : ` (figures describe ${mc.applies_to})`}.`);
    if (mc.top_recent_origin_states?.length) out.push('• Main origin states of recent movers then: ' + mc.top_recent_origin_states.slice(0, 3).map((o: Any) => o.state).join(', ') + '.');
  } else out.push(`• District migration figures: ${mc?.reason ?? 'not loaded'}.`);
  if (d.migration?.state_share_aged_15_29 != null) out.push(`• State level (2011): ${Math.round(d.migration.state_share_aged_15_29 * 100)}% of recent movers were aged 15–29 (work-age movement).`);
  out.push('• These tables describe 2011. They do not show current-month migration, seasonal or employment movement, or movement out of the district. Any link between migration and the activity above is a hypothesis, not a finding.');

  // 5
  h('5. Socioeconomic situation');
  const se: Any = d.socioeconomic;
  if (se?.available) {
    const worst = [...se.indicators].filter((i: Any) => i.percentile != null).sort((a: Any, b: Any) => b.percentile - a.percentile).slice(0, 3), best = [...se.indicators].filter((i: Any) => i.percentile != null).sort((a: Any, b: Any) => a.percentile - b.percentile)[0];
    out.push(`• Our SECC 2011-12 deprivation composite (rural households; our own index, not an official classification): ${dec(se.index, 1)} of 100, in the ${({ MOST_BACKWARD_FIFTH: 'most deprived fifth of districts (index 80+)', BACKWARD: 'second most deprived group of districts (index 60–80)', MIDDLE: 'middle group of districts (index 40–60)', BETTER_OFF: 'least deprived group of districts (index under 40)' } as Record<string, string>)[se.band] ?? se.band}${se.reliability === 'DIRECT' ? '' : ` (describes ${se.applies_to})`}.`);
    out.push('• Weakest indicators against all districts: ' + worst.map((i: Any) => `${i.label} (${Math.round(i.share * 100)}% of households, worse than ${Math.round(i.percentile)}% of districts)`).join('; ') + (best ? `. Relatively better: ${best.label} (worse than ${Math.round(best.percentile)}% of districts).` : '.'));
  } else out.push(`• SECC deprivation indicators: ${se?.reason ?? 'not loaded'}.`);
  if (se?.aspirational?.aspirational) out.push('• Listed under NITI Aayog\'s Aspirational Districts Programme (2018 list; source: Wikipedia\'s copy of the NITI list).');
  const sd: Any = d.scheme_context?.district;
  if (sd?.available) { const g = (k: string) => sd.measures.find((m: Any) => m.key === k)?.nfhs5; out.push(`• NFHS-5 (2019-21) household services: clean cooking fuel ${dec(g('clean_cooking_fuel'), 0)}%, improved sanitation ${dec(g('improved_sanitation'), 0)}%, electricity ${dec(g('electricity'), 0)}%.`); }
  const cn: Any = d.connectivity;
  if (cn?.available) {
    const g = (k: string) => cn.indicators.find((i: Any) => i.key === k), bk = g('bank_share'), mo = g('mobile_share'), co = g('internet_computer_share'), p = (v: number | null) => (v == null ? 'n/a' : `${Math.round(v * 100)}%`);
    const rel = (i: Any) => (i?.value == null || i?.state_median == null ? '' : i.value < i.state_median - 0.03 ? ' (below the state median of districts ' + p(i.state_median) + ')' : i.value > i.state_median + 0.03 ? ' (above the state median ' + p(i.state_median) + ')' : ' (close to the state median ' + p(i.state_median) + ')');
    out.push(`• Financial inclusion and connectivity, Census 2011${cn.reliability === 'DIRECT' || cn.reliability === 'NAME_MATCH' ? '' : ` (describes ${cn.applies_to})`}: households with a bank account ${p(bk?.value)}${rel(bk)}; with a mobile phone ${p(mo?.value)}${rel(mo)}; with a computer with internet ${p(co?.value)}. These are 2011 values (mobile and internet use are far higher now), useful for comparing districts, not as a current level.`);
  } else out.push(`• Bank-account and mobile/internet ownership: ${cn?.reason ?? 'not loaded'}.`);
  if (sd?.available) { const g = (k: string) => sd.measures.find((m: Any) => m.key === k); const wl = g('women_literate'), w10 = g('women_10yr_schooling'); if (wl?.nfhs5 != null || w10?.nfhs5 != null) out.push(`• Education (NFHS-5, 2019-21): ${wl?.nfhs5 != null ? dec(wl.nfhs5, 0) + '% of women literate' : ''}${wl?.nfhs5 != null && w10?.nfhs5 != null ? '; ' : ''}${w10?.nfhs5 != null ? dec(w10.nfhs5, 0) + '% of women with 10 or more years of schooling' : ''}.`); }
  out.push('• Poverty rate, current literacy of men and all ages, road connectivity and SDG indicators are not in the data, so those parts of the picture are missing. The indicators above could contribute to access difficulties, but the data does not show that they caused the activity above.');

  // 6
  h('6. Environmental situation');
  const wx: Any = d.weather;
  if (wx?.available && wx.months?.length) {
    const want = [...new Set([lead?.month, (d.anomalies ?? []).filter((a: Any) => a.kind === 'DROP' && a.statistically_unusual).slice(-1)[0]?.month].filter(Boolean))] as string[];
    for (const m of want) {
      const w = wx.months.find((x: Any) => x.month === m);
      if (!w) { out.push(`• ${ml(m)}: no weather record for this month.`); continue; }
      if (w.precip_vs_normal_pct == null && w.tmax_vs_normal_c == null) { out.push(`• ${ml(m)}: rainfall ${dec(w.precip_mm, 0)} mm, mean daily maximum ${dec(w.tmax_mean_c, 1)} °C; fewer than 3 earlier years, so no comparison with the usual ${MON[+m.slice(5, 7) - 1]} is possible.`); continue; }
      const wet = w.precip_vs_normal_pct != null && w.precip_vs_normal_pct >= 50 && (w.precip_mm ?? 0) >= 100, hot = (w.tmax_vs_normal_c != null && w.tmax_vs_normal_c >= 3) || (w.tmax_mean_c ?? 0) >= 40;
      out.push(`• ${ml(m)}: rainfall ${dec(w.precip_mm, 0)} mm against a usual ${dec(w.normal_precip_mm, 0)} mm for that month (${pc(w.precip_vs_normal_pct)}); mean daily maximum ${dec(w.tmax_mean_c, 1)} °C against a usual ${dec(w.normal_tmax_c, 1)} °C (${w.tmax_vs_normal_c == null ? 'n/a' : (w.tmax_vs_normal_c > 0 ? '+' : '') + dec(w.tmax_vs_normal_c, 1) + ' °C'}). ${wet ? 'Rainfall was well above normal: this is supporting evidence for possible weather-related access disruption, not proof.' : hot ? 'Temperatures were well above normal: possible heat-related disruption, not proof.' : 'Neither rainfall nor temperature was unusual for the month, so weather is not supported as an explanation on this evidence.'}`);
    }
    out.push(`• ${wx.source}. Reanalysis does not report floods, cyclones or road closures, and centre records are needed to confirm whether services were actually disrupted.`);
  } else out.push(`• Weather: ${String(wx?.reason ?? 'no weather data loaded').replace(/\.$/, '')}. So the affected month${lead ? ` (${ml(lead.month)})` : ''} cannot be compared with its historical average; weather can be neither supported nor ruled out.`);

  // 7
  h('7. Government schemes');
  out.push('• No scheme calendar (launch dates, district applicability, target groups) is loaded, so the timing of any scheme against the change cannot be tested; a scheme announcement would not prove local implementation or cause either.');
  if (sd?.available) { const hi = sd.measures.find((m: Any) => m.key === 'health_insurance'); if (hi?.nfhs5 != null) out.push(`• Background only: ${dec(hi.nfhs5, 0)}% of households in this district reported a member covered by a health insurance or financing scheme in NFHS-5${hi.change != null ? ` (${hi.change > 0 ? '+' : ''}${dec(hi.change, 1)} points since NFHS-4)` : ''}. This is a survey figure from 2019-21, not a measure of Aadhaar-linked scheme demand in the affected month.`); }

  // 8
  h('8. MBU and child situation');
  out.push(`• Estimated children aged 0–6: ${num(pop.estimated_2025_age_0_6)}. The age-5 and age-15 cohorts cannot be isolated (single-year ages, Census C-13, are not loaded), so the number due for a first or second mandatory biometric update is not known.`);
  out.push(`• Observed: ${num(mb.bio_updates_5_17_2025)} biometric updates for ages 5–17 in 2025 (${dec(mb.proxy_bio_updates_5_17_per_1000_pop_2025, 1)} per 1,000 estimated residents, national percentile ${dec(mb.proxy_percentile, 0)}; ${mb.yoy_same_months != null ? pc(mb.yoy_same_months * 100) + ' year on year' : 'no year-on-year figure'}). This is a proxy: the 5–17 band mixes MBU with other updates, and counts are transactions, not unique children. UIDAI MBU counts are not in the data.`);
  const gapSchools = mb.large_schools_far_from_centre, cd: Any = mb.camp_decision ?? { code: '?', demand_signal: false, access_gap: false, text: 'Camp decision not computed.' };
  const cond = `${cd.code === 'E' ? 'Targeted case' : 'Condition ' + cd.code}: ${cd.text}`, gap = cd.access_gap;
  out.push(`• Camp decision rule used: demand signal = shortfall flag, or 5–17 update rate in the lowest quarter nationally (${cd.demand_signal ? 'met' : 'not met'}); access gap = 20% or more of students in large schools far from a centre, or thin centre coverage (${cd.access_gap ? 'met' : 'not met'}). ${cond}`);
  const cands = (mb.camp_candidates ?? []).filter((c: Any) => !pin || c.pin === pin).slice(0, 4);
  if (cands.length) out.push(`• Schools that would benefit most${pin ? ` in PIN ${pin}` : ''} (students; km to nearest listed centre): ` + cands.map((c: Any) => `${c.school} (${num(c.students)}; ${dec(c.km_to_nearest_centre, 1)} km)`).join('; ') + '. Student numbers are school rolls, not eligible children.');
  else if (pin) out.push(`• No camp-candidate school is listed in PIN ${pin}.`);
  if (pin) out.push(`• The camp decision above is for the whole district. For a decision village by village in PIN ${pin} (distance from each village to the nearest centre), open the Village Camp Planner and search a village name.`);
  out.push(`• Estimated demand and confirmed outstanding MBU cases are different things: no confirmed outstanding count exists in the data.${gapSchools != null ? ` ${num(gapSchools)} large schools are far from a centre.` : ''}`);

  // 9
  h('9. Root-cause conclusion');
  const decline = (d.anomalies ?? []).filter((a: Any) => a.investigated && a.hypotheses?.length).slice(-1)[0];
  if (lead?.direction === 'DECREASE' && decline) {
    out.push(`Competing explanations for the ${ml(decline.month)} drop (${pc(decline.change_pct)}; India ${pc(decline.national_change_pct)}), ranked by the evidence found:`);
    const hs = [...decline.hypotheses].map((x: Any) => ({ x, c: evClass(x) })).sort((a, b) => RANK[a.c] - RANK[b.c]);
    hs.forEach(({ x, c }, i) => {
      const f = (x.items ?? []).filter((it: Any) => it.available && (it.support ?? 0) >= 0.5).map((it: Any) => it.detail), ag = (x.items ?? []).filter((it: Any) => it.available && it.support === 0).map((it: Any) => it.detail), na = (x.items ?? []).filter((it: Any) => !it.available).length;
      out.push(`${i + 1}. ${x.name}: ${c}.${f.length ? ' For: ' + f.slice(0, 2).join('; ') + '.' : ''}${ag.length ? ' Against: ' + ag.slice(0, 2).join('; ') + '.' : ''}${na ? ` ${na} check${na > 1 ? 's' : ''} could not be run (data missing).` : ''}`);
    });
    if (moves.some((m) => m.direction === 'DECREASE' && m.vs3 != null && m.vs3 <= -80)) out.push('Data-quality concern: at least one category fell by 80% or more against its recent average. A fall this large is more often a reporting, upload or district-mapping gap (for example a district created after the older records were filed) than a change in demand, so verify the data before acting on it.');
    out.push('A hypothesis marked insufficient is not ruled out; it simply cannot be tested with the data loaded.');
  } else if (lead?.direction === 'DECREASE') {
    out.push('The latest decline is not among the district-specific drops investigated by the pipeline (it is either within normal variation or too small to trigger investigation). From the data: ' + (unusual.length ? 'earlier unusual drops exist; see section 1.' : 'nothing shows it is more than ordinary month-to-month variation.') + ' Distinguishing an access problem from a normal fall in demand would need centre-level transaction logs, which are not loaded.');
  } else if (lead?.direction === 'INCREASE') {
    out.push(`The rise (${pc(lead.vs3)} against the 3-month average) cannot be called genuine population growth: the population estimate is a single 2025 figure with no monthly series. Explanations checked against the data:`);
    out.push(`• Duplicate or abnormal transactions: ${(d.quality_flags ?? []).length ? 'data-quality flags present (' + d.quality_flags.length + ').' : 'no data-quality flags raised.'}${er?.flags?.length ? ' Enrolment review flags: ' + er.flags.map((f: Any) => String(f.code ?? f).replace(/_/g, ' ').toLowerCase()).slice(0, 3).join(', ') + '.' : ''}`);
    if (er?.possible_ordinary_explanations?.length) out.push('• Ordinary explanations listed by the review: ' + er.possible_ordinary_explanations.slice(0, 4).join('; ') + '.');
    out.push('• Migration into the district, previously unserved residents, school or awareness drives, special update camps, welfare-scheme requirements, delayed historical uploads and changed reporting methods: not testable with the data loaded (no current migration, campaign, scheme-calendar or upload-date records).');
    out.push('No single cause is established. The next step is to check upload dates and campaign records with the local office.');
  } else out.push('Activity is within its recent range, so there is no change to attribute to a cause. The explanations above remain context, not findings.');

  // 10
  h('10. Recommended action');
  const rec: string[] = [];
  if (inf.centre_coverage_thin || pinsNoCentre >= Math.max(3, activePins * 0.3)) rec.push(`Additional Aadhaar centres: worth considering, because ${pinRowsAll.partial ? 'up to ' : ''}${num(pinsNoCentre)} of ${num(activePins)} PINs with Aadhaar activity have no listed centre (status and capacity of the listed ones are unknown). Use the Village Camp Planner to see which villages are farthest from a centre.`);
  if (gap) rec.push('Mobile enrolment units or school-based camps: supported for schools far from a centre' + (cands.length ? ` (start with ${cands[0].school}).` : '.'));
  if (cd.code === 'A') rec.push('School-based MBU camps: supported by the demand signal and access gap, as estimated demand only.');
  if (cd.code === 'B') rec.push('Awareness and school coordination rather than new camps: centres appear reachable.');
  if (lead?.direction === 'DECREASE' && inf.network_weak) rec.push('Improved service capacity: network is weak (below-par download speeds), so check connectivity at centres.');
  if (lead?.direction === 'INCREASE' || (focus === 'demographic' && lead?.direction !== 'STABLE')) rec.push('Further data verification first: confirm upload dates and local campaigns before treating the change as real demand.');
  if (!rec.length) rec.push(lead?.direction === 'STABLE' ? 'No additional intervention at present on this evidence; keep monitoring.' : 'Further data verification: the evidence does not point to a specific intervention yet.');
  rec.forEach((r) => out.push(`• ${r}`));
  out.push('• Migration-focused outreach: not supported; the data holds only 2011 migration context, no current movement.');
  (d.recommendations ?? []).filter((r: Any) => r.code !== 'DATA_REQUESTS').slice(0, 2).forEach((r: Any) => out.push(`• Pipeline suggestion (a hypothesis for a person to decide): ${r.title}: ${r.recommended_action}`));
  out.push('These are options for a person to decide, not verdicts.');

  // 11
  h('11. Evidence limitations');
  const miss = (d.recommendations ?? []).find((r: Any) => r.code === 'DATA_REQUESTS')?.missing_information ?? [];
  [
    'Aggregate transactions are not unique people, and individual completion of any update is not shown.',
    'Population is a 2025 estimate for rural villages and census towns; no monthly population, birth or unenrolled-resident figures.',
    'Centre status, capacity, working devices, appointments and utilisation are unknown.',
    'Weather, scheme calendars, campaigns, awareness and current migration are not loaded' + (miss.length ? ` (also missing: ${miss.join('; ')})` : '') + '.',
    'SECC and Census figures are 2011-12 and non-commercially licensed; the deprivation index is our own composite.',
    d.state && ['Tamil Nadu', 'Uttar Pradesh'].includes(d.state) ? 'Update files for this state are cut at Excel\'s row limit, so update counts are lower bounds and comparisons between months may be misleading.' : '',
  ].filter(Boolean).forEach((x) => out.push(`• ${x}`));
  return out.join('\n');
}

export function focusOf(q: string): Focus {
  if (/mbu|mandatory|biometric/.test(q)) return 'biometric';
  if (/demograph|address|name change|mobile/.test(q)) return 'demographic';
  if (/enrol/.test(q)) return 'enrolment';
  return 'all';
}
