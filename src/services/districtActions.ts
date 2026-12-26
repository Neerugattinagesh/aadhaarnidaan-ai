/**
 * Actions for one district, built from the dossier's current figures rather than copied from stored pipeline text.
 *  - Pipeline recommendations are kept, but their numbers are recomputed where the stored text was wrong
 *    (active PINs came from the centre file: "1 of 3" instead of "1 of 11").
 *  - Actions the pipeline never produced are added: PINs that fell sharply, and the camp decision.
 *  - When nothing needs doing, the list says so and what to keep watching, instead of showing only a data request.
 *  - Missing-data items drop anything that is in fact loaded (weather was listed as missing in 726 districts).
 * Every action is a suggestion for an officer, never a verdict.
 */
import { pinCoverage, coverageText } from '@/utils/pinCoverage';

type Any = any;
export type Strength = 'STRONG' | 'MODERATE' | 'WEAK' | 'INFO';
export interface ActionLink { label: string; to: string }
export interface DistrictAction { key: string; kind: 'act' | 'watch' | 'data'; title: string; action: string; evidence: string[]; strength: Strength; unknown: string[]; links: ActionLink[] }

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ml = (m?: string) => (m && /^\d{4}-\d{2}/.test(m) ? `${MON[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}` : m ?? '');
const n = (v: number) => v.toLocaleString('en-IN');
const pc = (v: number | null | undefined) => (v == null || !isFinite(v) ? 'n/a' : `${v > 0 ? '+' : ''}${v.toFixed(0)}%`);
const STR = (s?: string): Strength => (s === 'HIGH' || s === 'STRONG' ? 'STRONG' : s === 'MODERATE' ? 'MODERATE' : s === 'LOW' || s === 'WEAK' ? 'WEAK' : 'MODERATE');

export function buildDistrictActions(x: Any): DistrictAction[] {
  const key = encodeURIComponent(x.key), recs: Any[] = x.recommendations ?? [], out: DistrictAction[] = [];
  const has = (code: string) => recs.some((r) => r.code === code);
  const rec = (code: string) => recs.find((r) => r.code === code);
  const rows: Any[] = x.pincodes?.rows ?? [], cov = pinCoverage(x), pinLink = (p: string) => `/diagnosis/${key}?pin=${p}`;

  // 1. Incomplete source data comes first: other numbers for this district may be misleading.
  const ocd = rec('OBTAIN_COMPLETE_DATA');
  if (ocd) out.push({ key: 'data-complete', kind: 'act', title: ocd.title, action: ocd.recommended_action, evidence: ocd.evidence ?? [], strength: 'STRONG', unknown: [], links: [] });

  // 2. PINs that fell sharply (never produced by the pipeline as an action).
  const hp = rows.filter((r) => r.status === 'HIGH_PRIORITY').sort((a, b) => (a.change_pct ?? 0) - (b.change_pct ?? 0));
  if (hp.length) {
    const noC = hp.filter((r) => !(r.centres > 0));
    out.push({
      key: 'pins-fell', kind: 'act', title: `Check the ${hp.length} PIN${hp.length > 1 ? 's' : ''} where activity fell sharply`,
      action: `Ask the local office what changed in ${hp.length > 1 ? 'these PINs' : 'this PIN'} last month (centre closed, operator away, kit not working, camp ended).${noC.length ? ` ${noC.length} of them ha${noC.length > 1 ? 've' : 's'} no listed centre: use the Village Camp Planner to see which villages there are farthest from a centre.` : ''}`,
      evidence: hp.slice(0, 4).map((r) => `PIN ${r.pin}: ${n(r.last)} last month vs ${n(Math.round(r.trailing_3m_mean))} average (${pc(r.change_pct)}); ${r.centres > 0 ? `${r.centres} listed centre${r.centres > 1 ? 's' : ''}` : 'no listed centre'}`)
        .concat(x.pincodes?.national_change_pct != null ? [`India over the same months: ${pc(x.pincodes.national_change_pct)}`] : []),
      strength: hp.length >= 3 ? 'STRONG' : 'MODERATE', unknown: ['Centre opening days and staff in those PINs', 'Whether a camp or drive inflated the earlier months'],
      links: [...hp.slice(0, 3).map((r) => ({ label: `PIN ${r.pin}`, to: pinLink(r.pin) })), ...(noC.length ? [{ label: 'Village Camp Planner', to: '/village' }] : [])],
    });
  }

  // 2b. PINs whose fall reappears under other districts: confirm the re-mapping, do not treat it as lost access.
  const mv = rows.filter((r) => r.status === 'RECORDS_MOVED');
  for (const r of recs.filter((q) => q.code === 'CONFIRM_PIN_REMAPPING')) {
    const m = (r.title.match(/\d{4}-\d{2}/) || [])[0];
    out.push({ key: r.id, kind: 'act', title: m ? r.title.replace(m, ml(m)) : r.title, action: m ? r.recommended_action.replace(m, ml(m)) : r.recommended_action, evidence: (r.evidence ?? []).filter(Boolean), strength: 'STRONG', unknown: r.missing_information ?? [], links: [] });
  }
  if (mv.length) {
    const dest = new Map<string, number>();
    mv.forEach((r) => (r.moved?.to ?? []).forEach((t: Any) => dest.set(t.district, (dest.get(t.district) ?? 0) + t.gain)));
    const top = [...dest.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => k);
    out.push({
      key: 'records-moved', kind: 'watch', title: `${mv.length} PIN${mv.length > 1 ? 's' : ''} fell here because their records moved to other districts`,
      action: `Most of what these PINs lost now appears under the same PIN codes in ${top.join(', ') || 'other districts'}. This looks like a PIN-to-district re-mapping, not people losing access. Confirm the change with the state UIDAI office and compare this district together with those districts.`,
      evidence: mv.slice(0, 4).map((r) => `PIN ${r.pin}: ${pc(r.change_pct)} here; ${n(Math.round(r.moved?.gained_elsewhere ?? 0))} of ${n(Math.round(r.moved?.lost ?? 0))} lost updates reappear in ${(r.moved?.to ?? []).map((t: Any) => t.district).join(', ')}`),
      strength: 'STRONG', unknown: ['Official PIN-to-district mapping and the date it changed'],
      links: mv.slice(0, 3).map((r) => ({ label: `PIN ${r.pin}`, to: pinLink(r.pin) })),
    });
  }

  // 3. Unexplained drop: ask the regional office.
  for (const r of recs.filter((q) => q.code === 'MANUAL_REVIEW_OF_UNEXPLAINED_DROP')) {
    const m = (r.title.match(/\d{4}-\d{2}/) || [])[0];
    out.push({ key: r.id, kind: 'act', title: m ? r.title.replace(m, ml(m)) : r.title, action: m ? r.recommended_action.replace(m, ml(m)) : r.recommended_action, evidence: r.evidence ?? [], strength: STR(r.evidence_strength),
      unknown: (r.missing_information ?? []).filter((u: string) => !(x.weather?.available && /^weather\b/i.test(u))).map((u: string) => (x.weather?.available ? u.replace(/^Weather, /i, '') : u)), links: [] });
  }

  // 4. Centre coverage, recomputed from the PIN activity rows.
  const noCentre = rows.filter((r) => !(r.centres > 0)).sort((a, b) => (b.vol12 ?? 0) - (a.vol12 ?? 0));
  if (has('REVIEW_CENTRE_COVERAGE') || (!cov.partial && cov.active >= 4 && cov.noCentre >= Math.max(3, cov.active * 0.5))) {
    const r = rec('REVIEW_CENTRE_COVERAGE');
    out.push({
      key: 'coverage', kind: 'act', title: 'Review centre coverage in PINs without a listed centre',
      action: `${cov.partial ? 'Up to ' : ''}${n(cov.noCentre)} of ${n(cov.active)} PINs with Aadhaar activity have no listed centre. Check whether their residents can reach a centre nearby; plan a camp or mobile unit where they cannot. Start with the busiest PINs below.`,
      evidence: [`${coverageText(cov)} active PINs have a listed centre`, ...noCentre.slice(0, 3).map((q) => `PIN ${q.pin}: ${n(q.vol12)} updates in 12 months, no listed centre`),
        ...(r?.evidence ?? []).filter((e: string) => /percentile/i.test(e))],
      strength: STR(r?.evidence_strength ?? 'MODERATE'), unknown: ['Whether the listed centres are open and their daily capacity'],
      links: [...noCentre.slice(0, 3).map((q) => ({ label: `PIN ${q.pin}`, to: pinLink(q.pin) })), { label: 'Village Camp Planner', to: '/village' }],
    });
  }

  // 5. School-based child update camps (pipeline rec, or the district camp decision A).
  const cd = x.child_mbu?.camp_decision, sc = rec('PLAN_SCHOOL_BASED_MBU_CAMPS');
  if (sc || cd?.code === 'A') {
    const cands: Any[] = x.child_mbu?.camp_candidates ?? [];
    out.push({ key: 'mbu-camps', kind: 'act', title: sc?.title ?? 'Consider school-based child biometric update camps',
      action: sc?.recommended_action ?? cd.text, evidence: cands.length ? cands.slice(0, 4).map((c) => `${c.school}: ${n(c.students)} students, ${Number(c.km_to_nearest_centre).toFixed(1)} km from a centre`) : sc?.evidence ?? [],
      strength: STR(sc?.evidence_strength ?? 'MODERATE'), unknown: ['Children actually due for the age-5 and age-15 updates (UIDAI MBU counts are not loaded)', 'School calendars and kit availability'],
      links: [{ label: 'MBU dashboard', to: `/mbu/${key}` }] });
  }

  // 6. Connectivity audit.
  const net = rec('AUDIT_CENTRE_CONNECTIVITY');
  if (net) out.push({ key: net.id, kind: 'act', title: net.title.replace(/ \(hypothesis\)$/, ''), action: net.recommended_action, evidence: net.evidence ?? [], strength: 'WEAK', unknown: net.missing_information ?? [], links: [] });

  // 7. Forecast watch.
  const fw = rec('WATCHLIST_FORECAST_DECLINE');
  if (fw) out.push({ key: fw.id, kind: 'watch', title: fw.title, action: fw.recommended_action, evidence: fw.evidence ?? [], strength: STR(fw.evidence_strength), unknown: fw.missing_information ?? [], links: [] });

  // 8. Nothing to do: say so, with what to keep an eye on.
  if (!out.some((a) => a.kind === 'act')) {
    const done = (x.timeline ?? []).filter((t: Any) => !t.partial && t.total != null), last = done[done.length - 1], prev = done[done.length - 2];
    const chg = last && prev?.total ? (last.total / prev.total - 1) * 100 : null, review = rows.filter((r) => r.status === 'REVIEW' || r.status === 'WATCH');
    out.push({ key: 'monitor', kind: 'watch', title: 'No intervention needed now: keep monitoring',
      action: `No PIN fell sharply, no drop is unexplained and centre coverage is not thin, so there is nothing specific to act on this month.${review.length ? ` Keep an eye on the ${review.length} PIN${review.length > 1 ? 's' : ''} marked review or watch.` : ''}`,
      evidence: [last ? `${ml(last.month)}: ${n(last.total)} updates (${pc(chg)} vs the month before)` : 'Monthly activity not available', `${coverageText(cov)} active PINs have a listed centre`,
        ...review.slice(0, 3).map((r) => `PIN ${r.pin}: ${pc(r.change_pct)} vs its 3-month average (${String(r.status).toLowerCase()})`)],
      strength: 'INFO', unknown: [], links: review.slice(0, 3).map((r) => ({ label: `PIN ${r.pin}`, to: pinLink(r.pin) })) });
  }

  // 9. Data gaps, last, without items that are actually loaded.
  const dr = rec('DATA_REQUESTS');
  const gaps = ((dr?.missing_information ?? []) as string[]).filter((g) => !(x.weather?.available && /^weather/i.test(g)));
  if (gaps.length) out.push({ key: 'data-gaps', kind: 'data', title: 'Data that would sharpen this diagnosis',
    action: 'Not needed to act on the items above. Loading these and re-running the pipeline would let more explanations be tested.', evidence: gaps, strength: 'INFO', unknown: [], links: [] });
  return out;
}
