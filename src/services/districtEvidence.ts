/**
 * Evidence board for one district: every figure the diagnosis rests on, grouped, with where it comes from.
 * Shown on the Evidence tab for every district (634 districts have no investigated drop, so before this
 * the tab said only "No investigated drop"). Built from the dossier; nothing is generated freely.
 */
import { pinCoverage, coverageText } from '@/utils/pinCoverage';

type Any = any;
export type Basis = 'Observed' | 'Derived' | 'Estimate' | 'Survey' | 'Not available';
export interface EvItem { label: string; value: string; note?: string; basis: Basis; tone?: 'bad' | 'good' | 'neutral' }
export interface EvGroup { title: string; why: string; items: EvItem[] }

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ml = (m?: string) => (m && /^\d{4}-\d{2}/.test(m) ? `${MON[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}` : m ?? '');
const n = (v: unknown) => (typeof v === 'number' && isFinite(v) ? Math.round(v).toLocaleString('en-IN') : 'n/a');
const pc = (v: number | null | undefined, d = 0) => (v == null || !isFinite(v) ? 'n/a' : `${v > 0 ? '+' : ''}${v.toFixed(d)}%`);
const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);

const COMPONENT: Record<string, string> = {
  access: 'Access to centres', structural_activity: 'Low activity for the population', instability: 'Unstable month to month',
  forecast: 'Forecast decline risk', network: 'Weak network', child_mbu: 'Child biometric update gap',
};
const FLAG: Record<string, string> = {
  MONTHS_WITH_MISSING_DAYS: 'Some months have days with no records',
  NETWORK_EVIDENCE_THIN: 'Few network speed tests',
  PER_POPULATION_RATIOS_NOT_RELIABLE: 'Per-population figures unreliable (mostly urban)',
  HIGH_DUPLICATE_SHARE: 'Many exact duplicate rows',
  MISSING_MONTHS: 'Whole months missing',
  SOURCE_TRUNCATED: 'Source records cut off',
};

export function buildEvidence(x: Any): EvGroup[] {
  const G: EvGroup[] = [];
  const done: Any[] = (x.timeline ?? []).filter((t: Any) => !t.partial && t.total != null);
  const last = done[done.length - 1], prev = done[done.length - 2];

  // 1. What happened last month
  if (last) {
    const avg3 = mean(done.slice(-4, -1).map((t) => t.total));
    const nat = last.national_index && prev?.national_index ? (last.national_index / prev.national_index - 1) * 100 : null;
    const vs3 = avg3 ? (last.total / avg3 - 1) * 100 : null;
    const items: EvItem[] = [
      { label: `${ml(last.month)} updates`, value: n(last.total), note: `biometric ${n(last.bio)} + demographic ${n(last.demo)}`, basis: 'Observed' },
      { label: 'vs the month before', value: pc(prev?.total ? (last.total / prev.total - 1) * 100 : null), note: nat != null ? `India ${pc(nat)}` : undefined, basis: 'Observed' },
      { label: 'vs the 3 months before', value: pc(vs3), basis: 'Derived', tone: vs3 != null && vs3 <= -25 ? 'bad' : 'neutral' },
    ];
    const tr = x.trend ?? {};
    if (tr.yoy_change_same_months != null) items.push({ label: 'Same months, year on year', value: pc(tr.yoy_change_same_months * 100), note: tr.yoy_vs_national_pp != null ? `${tr.yoy_vs_national_pp > 0 ? '+' : ''}${tr.yoy_vs_national_pp.toFixed(0)} points vs India (${tr.months_compared_yoy} months compared)` : undefined, basis: 'Derived', tone: tr.yoy_vs_national_pp <= -10 ? 'bad' : tr.yoy_vs_national_pp >= 10 ? 'good' : 'neutral' });
    if (tr.slope_last6_per_month_pct_of_mean != null) items.push({ label: 'Trend over the last 6 months', value: `${pc(tr.slope_last6_per_month_pct_of_mean, 1)} a month`, note: 'straight-line slope, as a share of the average', basis: 'Derived' });
    G.push({ title: 'What happened', why: 'The latest complete month against recent months and against India.', items });
  }

  // 2. Drops that were checked, and why each was or was not investigated
  const months12 = new Set(done.slice(-12).map((t) => t.month));
  const drops: Any[] = (x.anomalies ?? []).filter((a: Any) => a.kind === 'DROP' && months12.has(a.month)).sort((a: Any, b: Any) => (a.month < b.month ? 1 : -1));
  const surges: Any[] = (x.anomalies ?? []).filter((a: Any) => a.kind === 'SURGE' && months12.has(a.month));
  const dropItems: EvItem[] = drops.map((a) => ({
    label: `${ml(a.month)}: ${pc(a.change_pct)}`, value: a.investigated ? (a.outcome === 'EXPLAINED_BY_EVIDENCE' ? 'Investigated, explained' : 'Investigated, unexplained') : a.scope === 'COMMON_WITH_NATIONAL' ? 'Not investigated' : 'Not investigated',
    note: a.investigated ? `India ${pc(a.national_change_pct)}; see the drop under review above` : a.scope === 'COMMON_WITH_NATIONAL' ? `India fell too (${pc(a.national_change_pct)}): a national pattern, not specific to this district` : `India ${pc(a.national_change_pct)}; within this district's normal month-to-month swings (unusualness score ${a.robust_z?.toFixed?.(1) ?? 'n/a'}; investigated only at -2.5 or lower)`,
    basis: 'Derived', tone: a.investigated && a.outcome !== 'EXPLAINED_BY_EVIDENCE' ? 'bad' : 'neutral',
  }));
  if (!dropItems.length) dropItems.push({ label: 'Falls of 25% or more in the last 12 months', value: 'None', basis: 'Derived', tone: 'good' });
  if (surges.length) dropItems.push({ label: 'Unusual rises in the last 12 months', value: String(surges.length), note: surges.map((s) => `${ml(s.month)} ${pc(s.change_pct)}`).join(', '), basis: 'Derived' });
  G.push({ title: 'Drops checked', why: 'Every month that fell 25% or more against the 3 months before it. Only falls that are both unusual for this district and not shared with India are investigated.', items: dropItems });

  // 3. Priority score
  const dc = x.dcri ?? {};
  const comp = Object.entries(dc.components ?? {}) as [string, number | null][];
  if (comp.length) G.push({
    title: 'Priority score', why: `Score ${dc.score ?? 'n/a'} of 100${dc.rank ? `, rank ${dc.rank} in India, ${dc.rank_in_state} in the state` : ''}. Each part is a percentile among districts: higher means worse.`,
    items: comp.map(([k, v]) => ({ label: COMPONENT[k] ?? k, value: v == null ? 'no data' : `${v.toFixed(0)} / 100`, note: (dc.drivers ?? []).includes(k) ? 'main driver' : undefined, basis: v == null ? 'Not available' : 'Derived', tone: v == null ? 'neutral' : v >= 75 ? 'bad' : v <= 25 ? 'good' : 'neutral' })),
  });

  // 4. Access
  const im = x.infrastructure?.metrics ?? {}, cov = pinCoverage(x);
  const acc: EvItem[] = [
    { label: 'Listed Aadhaar centres', value: n(im.centres ?? x.headline?.centres), basis: 'Observed' },
    { label: 'Active PINs with a listed centre', value: coverageText(cov), note: cov.active && !cov.partial ? `${Math.round((cov.withCentre / cov.active) * 100)}%` : undefined, basis: 'Observed', tone: cov.active && cov.withCentre / cov.active < 0.4 ? 'bad' : 'neutral' },
  ];
  if (im.centres_per_100k_mapped_pop != null) acc.push({ label: 'Centres per 1 lakh residents', value: im.centres_per_100k_mapped_pop.toFixed(1), note: im.centres_per_100k_percentile != null ? `national percentile ${Math.round(im.centres_per_100k_percentile)}` : undefined, basis: 'Derived' });
  if (im.large_schools != null) acc.push({ label: 'Large schools 5 km+ from a centre', value: `${n(im.large_schools_far_from_centre)} of ${n(im.large_schools)}`, note: `${n(im.students_in_far_large_schools)} students`, basis: 'Observed', tone: (im.far_students_share ?? 0) >= 0.2 ? 'bad' : 'neutral' });
  if (im.network_download_mbps != null) acc.push({ label: 'Network download speed', value: `${im.network_download_mbps.toFixed(0)} Mbps`, note: im.network_share_tiles_below_10mbps != null ? `${Math.round(im.network_share_tiles_below_10mbps * 100)}% of map tiles below 10 Mbps` : undefined, basis: 'Observed' });
  G.push({ title: 'Access to centres', why: 'Whether residents can reach a centre. Centre opening hours and capacity are not in the data.', items: acc });

  // 5. Compared with similar districts
  const pe = x.peer ?? {};
  if (pe.updates_2025 != null) G.push({ title: 'Compared with other districts', why: 'Activity relative to population, against India and the state.', items: [
    { label: 'Updates in 2025', value: n(pe.updates_2025), basis: 'Observed' },
    ...(pe.updates_per_1000_pop_2025 != null ? [{ label: 'Per 1,000 residents', value: pe.updates_per_1000_pop_2025.toFixed(0), note: `higher than ${Math.round(pe.pct_national_activity_per_1000 ?? 0)}% of districts in India, ${Math.round(pe.pct_in_state_activity_per_1000 ?? 0)}% in the state`, basis: 'Derived' as Basis, tone: (pe.pct_national_activity_per_1000 ?? 50) <= 20 ? 'bad' as const : 'neutral' as const }] : []),
    ...(pe.peer_group_label ? [{ label: 'Similar districts', value: `Group ${pe.peer_group}`, note: pe.peer_group_label, basis: 'Derived' as Basis }] : []),
  ] });

  // 6. Weather in the latest month
  const wm: Any = (x.weather?.months ?? []).find((w: Any) => w.month === last?.month);
  if (wm) G.push({ title: `Weather, ${ml(wm.month)}`, why: 'Unusual rain or heat can keep people from travelling to a centre.', items: [
    { label: 'Rainfall', value: `${n(wm.precip_mm)} mm`, note: wm.normal_precip_mm != null ? `usual ${n(wm.normal_precip_mm)} mm (${pc(wm.precip_vs_normal_pct)})` : 'no usual level to compare', basis: 'Observed', tone: (wm.precip_vs_normal_pct ?? 0) >= 50 && (wm.precip_mm ?? 0) >= 100 ? 'bad' : 'neutral' },
    { label: 'Average daily maximum', value: `${wm.tmax_mean_c?.toFixed?.(1) ?? 'n/a'} °C`, note: wm.tmax_vs_normal_c != null ? `usual ${wm.normal_tmax_c?.toFixed?.(1)} °C (${wm.tmax_vs_normal_c > 0 ? '+' : ''}${wm.tmax_vs_normal_c.toFixed(1)} °C)` : undefined, basis: 'Observed', tone: (wm.tmax_vs_normal_c ?? 0) >= 3 ? 'bad' : 'neutral' },
  ] });

  // 7. Data checks
  const qf: Any[] = x.quality_flags ?? [];
  G.push({ title: 'Data checks', why: 'Problems in the source records that could distort the figures above.', items: qf.length
    ? qf.map((q) => ({ label: FLAG[q.code] ?? String(q.code).replace(/_/g, ' ').toLowerCase(), value: String(q.severity ?? '').toLowerCase() || 'flag', note: q.detail, basis: 'Observed' as Basis, tone: q.severity === 'HIGH' ? 'bad' as const : 'neutral' as const }))
    : [{ label: 'Quality checks', value: 'No problems found', basis: 'Observed', tone: 'good' }] });
  return G;
}
