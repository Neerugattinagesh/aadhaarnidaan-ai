import { useIndex } from '@/hooks/useDiagnosis';
import { buildRootCause } from '@/services/rootCause';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Activity, AlertTriangle, ArrowDownRight, ArrowUpRight, Building2, Mailbox, MessagesSquare, ShieldCheck, TrendingDown, Users, TrendingUp, type LucideIcon } from 'lucide-react';
import Loading from '@/components/ui/Loading';
import Table from '@/components/ui/Table';
import DistrictMap, { type Layers } from '@/components/diagnosis/DistrictMap';
import WeatherPanel from '@/components/diagnosis/WeatherPanel';
import NidaanPanel from '@/components/diagnosis/NidaanPanel';
import { Caveat, FLAG_LABEL, Pending, ReviewChip, SAT_LABEL, Sparkline, STATUS_STYLE, StatusChip, TierBadge, monthLabel } from '@/components/diagnosis/bits';
import { useAsync } from '@/hooks/useAsync';
import { diagnosisApi } from '@/services/diagnosisApi';
import { fmtNumber } from '@/utils/format';
import { paths } from '@/utils/routes';
import DetailedSections from './DetailedSections';
import SectionBoundary from '@/components/ui/SectionBoundary';
import type { PinRow } from '@/types/diagnosis';

const sgn = (n: number | null | undefined, d = 0) => (n == null || !isFinite(n) ? 'n/a' : `${n > 0 ? '+' : ''}${n.toFixed(d)}%`);
const SERVICES = (t: string) => (t.startsWith('Enrolment') ? ['E', 'D', 'B'] : ['D']);
const SVC_STYLE: Record<string, string> = { E: 'bg-emerald-50 text-emerald-700', D: 'bg-sky-50 text-sky-700', B: 'bg-violet-50 text-violet-700' };

function Kpi({ icon: Icon, label, value, sub, tone = 'blue', up }: { icon: LucideIcon; label: string; value: string; sub?: string; tone?: 'blue' | 'green' | 'orange' | 'red' | 'slate'; up?: boolean | null }) {
  const t = { blue: 'bg-sky-50 text-brand', green: 'bg-emerald-50 text-emerald-600', orange: 'bg-orange-50 text-brand-orange', red: 'bg-red-50 text-red-600', slate: 'bg-slate-100 text-slate-500' }[tone];
  return (
    <div className="panel-tight flex items-center gap-3">
      <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-xl ${t}`}><Icon size={22} aria-hidden /></span>
      <div className="min-w-0"><p className="text-xs leading-tight text-slate-500">{label}</p><p className={`font-bold leading-tight ${value.length > 9 ? 'text-base' : 'text-[22px]'}`}>{value}</p>
        {sub && <p className={`flex items-center gap-0.5 text-[11px] font-medium ${up === true ? 'text-emerald-600' : up === false ? 'text-red-600' : 'text-slate-400'}`}>{up === true && <ArrowUpRight size={12} />}{up === false && <ArrowDownRight size={12} />}{sub}</p>}</div>
    </div>
  );
}

export default function DistrictIntelligence() {
  const { key = '' } = useParams();
  const dk = decodeURIComponent(key);
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const d = useAsync(() => diagnosisApi.district(dk), [dk]);
  const idx = useIndex();
  const v8 = useAsync(() => diagnosisApi.v8map(), []);
  const [view, setView] = useState<'map' | 'pins'>('map');
  const [layers, setLayers] = useState<Layers>({ activity: true, anomalies: true, centres: true });
  const [pin, setPin] = useState<string | null>(sp.get('pin'));
  const [pinQ, setPinQ] = useState('');
  const [legend, setLegend] = useState(true);
  useEffect(() => { setPin(sp.get('pin')); }, [sp, dk]);
  useEffect(() => { try { localStorage.setItem('nidaan.lastDistrict', dk); } catch { /* ignore */ } }, [dk]);

  const x = d.data;
  const siblings = useMemo(() => (idx.data && x ? idx.data.filter((r) => r.state === x.state) : []), [idx.data, x]);
  const states = useMemo(() => [...new Set((idx.data ?? []).map((r) => r.state))].sort(), [idx.data]);
  if (d.error) return <div role="alert" className="panel text-sm text-red-700">{d.error}</div>;
  if (d.loading || !x) return <Loading label="Loading district intelligence" />;

  const h = x.headline, pc = x.pincodes;
  const done = x.timeline.filter((t) => !t.partial && t.total != null);
  const last = done[done.length - 1], prev = done[done.length - 2];
  const chg = last && prev?.total ? (last.total! / prev.total - 1) * 100 : null;
  const inv = (x.anomalies as any[]).filter((a) => a.investigated);
  const last12m = new Set((x.timeline as any[]).filter((t) => !t.partial).slice(-12).map((t) => t.month)); const cand12 = (x.anomalies as any[]).filter((a) => last12m.has(a.month));
  const unusualN = cand12.filter((a) => a.statistically_unusual && a.scope === 'DISTRICT_SPECIFIC').length, nearN = cand12.filter((a) => !(a.statistically_unusual && a.scope === 'DISTRICT_SPECIFIC')).length;
  const unexplained = inv.filter((a) => a.outcome === 'UNEXPLAINED_MANUAL_REVIEW').length;
  const fc = x.forecast;
  const centreLink = (() => { const hit = Object.entries(v8.data ?? {}).find(([, k]) => k === x.key); if (!hit) return null; const [code, ...rest] = hit[0].split('|'); return paths.district(code, rest.join('|')); })();
  const pins: PinRow[] = (pc?.rows as PinRow[]) ?? [];
  const sel = pins.find((p) => p.pin === pin) ?? null;
  const centres = ((x.centre_list?.rows ?? []) as any[]).filter((c) => c.lat != null && c.lon != null);
  const volPct = (p: PinRow) => { const v = [...pins.map((q) => q.vol12)].sort((a, b) => a - b); const r = v.filter((z) => z < p.vol12).length / Math.max(1, v.length); return r >= 0.67 ? 'High' : r >= 0.33 ? 'Moderate' : 'Low'; };
  const tlChart = x.timeline.map((t) => ({ m: monthLabel(t.month), Enrolment: (t.enrol_0_5 ?? 0) + (t.enrol_5_17 ?? 0) + (t.enrol_18p ?? 0) || null, 'Demographic update': t.demo, 'Biometric update': t.bio, partial: t.partial }));
  const e12 = x.timeline.filter((t) => !t.partial).slice(-12);
  const ageData = [{ band: '0–5', v: e12.reduce((s, t) => s + (t.enrol_0_5 ?? 0), 0) }, { band: '5–17', v: e12.reduce((s, t) => s + (t.enrol_5_17 ?? 0), 0) }, { band: '18+', v: e12.reduce((s, t) => s + (t.enrol_18p ?? 0), 0) }];
  const hasEnrol = ageData.some((a) => a.v > 0);
  const filteredPins = pins.filter((p) => !pinQ || p.pin.startsWith(pinQ));
  const sc = x.secc;
  const pop = x.population, er = x.enrolment_review, hf = pop?.holders_formula, bio = x.biometric, demo = x.demographic, mg = x.migration_census, se = x.socioeconomic, sch = x.scheme_context, cn = x.connectivity;

  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-deep-900 text-white shadow"><Building2 size={20} aria-hidden /></span>
          <div><h1 className="text-2xl font-bold">District Dashboard – {x.district}</h1>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-sm text-slate-500">
              <Link to="/diagnosis" className="hover:underline">India</Link> ›
              <select aria-label="State" className="select !h-8 !py-0 text-xs" value={x.state} onChange={(e) => { const f = (idx.data ?? []).find((r) => r.state === e.target.value); if (f) nav(`/diagnosis/${encodeURIComponent(f.key)}`); }}>{states.map((s) => <option key={s}>{s}</option>)}</select> ›
              <select aria-label="District" className="select !h-8 !py-0 text-xs" value={x.key} onChange={(e) => nav(`/diagnosis/${encodeURIComponent(e.target.value)}`)}>{siblings.map((r) => <option key={r.key} value={r.key}>{r.district}</option>)}</select>
              <TierBadge tier={x.dcri.tier} />{x.dcri.rank && <span className="text-xs">rank {x.dcri.rank} · score {x.dcri.score}</span>}
            </div></div>
        </div>
        <div className="flex items-center gap-2">
          <span className="chip bg-white text-brand shadow-sm ring-1 ring-sky-100"><ShieldCheck size={13} /> Scope: {x.district} district</span>
          <Link to={`/mbu/${encodeURIComponent(x.key)}`} className="rounded-xl border border-sky-100 bg-white px-3 py-2 text-xs font-semibold text-brand shadow-sm hover:bg-sky-50">MBU dashboard</Link>
          {centreLink && <Link to={centreLink} className="rounded-xl border border-sky-100 bg-white px-3 py-2 text-xs font-semibold text-brand shadow-sm hover:bg-sky-50">Centre dashboard</Link>}
        </div>
      </div>

      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-7">
        <Kpi icon={Activity} label={last ? `Total activity · ${monthLabel(last.month)}` : 'Total activity'} value={last ? fmtNumber(last.total!) : 'n/a'} sub={chg != null ? `${sgn(chg, 1)} vs previous month` : undefined} up={chg == null ? null : chg >= 0} />
        <Kpi icon={Mailbox} label="Active PIN codes" value={fmtNumber(pc?.pins_total ?? h.pins_with_activity ?? 0)} sub={pc ? `${pc.high_priority} high priority` : undefined} up={pc && pc.high_priority > 0 ? false : null} tone="green" />
        <Kpi icon={Building2} label="Aadhaar centres" value={h.centres == null ? 'n/a' : fmtNumber(h.centres)} sub={h.centres === 0 ? 'none listed' : 'from centre list'} tone="blue" />
        <Kpi icon={AlertTriangle} label="Unusual drops (12 mo)" value={String(unusualN)} sub={unexplained ? `${unexplained} unexplained` : unusualN ? 'all explained' : nearN ? `${nearN} big move${nearN > 1 ? 's' : ''}, all within normal swings` : 'activity within normal range'} up={unexplained ? false : null} tone="red" />
        <Kpi icon={Users} label="Aadhaar holders (est.)" value={x.population?.holders_formula?.available ? fmtNumber(x.population.holders_formula.estimated_holders) : 'n/a'} sub="population + new enrolment" tone="green" />
        <Kpi icon={MessagesSquare} label="Citizen / verified reports" value="Not connected" sub="feed not supplied" tone="slate" />
        <Kpi icon={fc?.decline_risk ? TrendingDown : TrendingUp} label="Forecast, next 3 months" value={fc?.available ? (fc.decline_risk ? 'Decline risk' : 'No decline signal') : 'No forecast'} sub={fc?.available ? `${sgn(fc.mean_change_vs_trailing_3m_pct)} vs last 3 months` : undefined} up={fc?.available ? !fc.decline_risk : null} tone={fc?.decline_risk ? 'orange' : 'green'} />
      </div>
      {(x.quality_flags as any[]).filter((f) => f.severity !== 'LOW').slice(0, 2).map((f) => <div key={f.code} className="mb-3"><Caveat><strong>{String(f.code).replace(/_/g, ' ').toLowerCase()}:</strong> {f.detail}</Caveat></div>)}

      <div className="mb-5 grid gap-5 xl:grid-cols-[1.55fr_1fr]">
        <section className="panel">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <div className="flex gap-1 rounded-xl bg-sky-50/70 p-1" role="tablist">
              <button role="tab" aria-selected={view === 'map'} onClick={() => setView('map')} className={`tab ${view === 'map' ? 'tab-on' : ''}`}>Map view</button>
              <button role="tab" aria-selected={view === 'pins'} onClick={() => setView('pins')} className={`tab ${view === 'pins' ? 'tab-on' : ''}`}>Pincode view</button>
            </div>
            <input value={pinQ} onChange={(e) => { setPinQ(e.target.value.replace(/\D/g, '').slice(0, 6)); if (e.target.value.length === 6 && pins.some((p) => p.pin === e.target.value)) { setPin(e.target.value); setView('map'); } }} inputMode="numeric" placeholder="Search pincode…" aria-label="Search pincode in this district" className="select ml-auto w-44 font-normal" />
          </div>
          {!pc ? <Pending title="No PIN-level records for this district">The update files hold no PIN rows that link to this district.</Pending> : view === 'map' ? (
            <div className="relative">
              <DistrictMap pins={pins} centres={centres} layers={layers} selected={pin} onSelect={setPin} fallback={x.centroid} />
              <div className="absolute left-14 top-3 z-[500] w-56 rounded-2xl bg-white/95 p-3 text-xs shadow-lg ring-1 ring-sky-100 backdrop-blur">
                <button onClick={() => setLegend((o) => !o)} aria-expanded={legend} className="flex w-full items-center justify-between text-sm font-semibold">Map layers <span className="text-slate-400">{legend ? '−' : '+'}</span></button>
                {legend && <div className="mt-1.5">
                {([['activity', 'Activity by PIN'], ['anomalies', 'Anomalies (halo)'], ['centres', 'Aadhaar centres']] as const).map(([k, l]) => (
                  <label key={k} className="flex cursor-pointer items-center gap-2 py-0.5"><input type="checkbox" checked={layers[k]} onChange={(e) => setLayers({ ...layers, [k]: e.target.checked })} className="accent-brand" />{l}</label>))}
                {['Citizen complaints (no feed)', 'Demand forecast (district only)', 'Service pressure (no logs)'].map((l) => <label key={l} className="flex items-center gap-2 py-0.5 text-slate-400"><input type="checkbox" disabled />{l}</label>)}
                <div className="mt-2 border-t border-sky-50 pt-2"><p className="mb-1 font-semibold">PIN status</p>
                  {(['HIGH_PRIORITY', 'REVIEW', 'RECORDS_MOVED', 'WATCH', 'NORMAL', 'LOW_VOLUME'] as const).map((s) => <p key={s} className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: STATUS_STYLE[s].color }} />{STATUS_STYLE[s].label}</p>)}
                  <p className="mt-1 flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-brand-cyan ring-2 ring-deep-900" />Aadhaar centre</p></div></div>}
              </div>
              {sel && (
                <div className="absolute bottom-3 right-3 z-[500] w-64 rounded-2xl bg-white p-4 text-xs shadow-xl ring-1 ring-sky-100">
                  <button onClick={() => setPin(null)} aria-label="Close" className="absolute right-3 top-2 text-slate-400 hover:text-slate-700">✕</button>
                  <p className="text-sm font-bold">Pincode {sel.pin}</p>
                  <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                    <dt className="text-slate-500">Activity</dt><dd className="font-medium">{volPct(sel)} <span className="text-slate-500">({fmtNumber(sel.last)} last month)</span></dd>
                    <dt className="text-slate-500">Change</dt><dd className="font-medium">{sel.change_pct == null ? 'low volume' : sgn(sel.change_pct, 1)}</dd>
                    <dt className="text-slate-500">Centres</dt><dd className="font-medium">{sel.centres}</dd>
                    <dt className="text-slate-500">Status</dt><dd><StatusChip status={sel.status} /></dd></dl>
                  {(sel.status === 'HIGH_PRIORITY' || sel.status === 'REVIEW') && <p className="mt-2 font-semibold text-brand-orange">Investigation recommended</p>}
                  <div className="mt-2"><Sparkline values={sel.series} w={224} h={34} color={STATUS_STYLE[sel.status].color} /></div>
                </div>)}
            </div>
          ) : (
            <Table<PinRow> rows={filteredPins} rowKey={(r) => r.pin} maxHeight={470} columns={[
              { header: 'PIN', cell: (r) => <button className="font-medium text-brand underline" onClick={() => { setPin(r.pin); setView('map'); }}>{r.pin}</button> },
              { header: '12-month trend', cell: (r) => <Sparkline values={r.series} color={STATUS_STYLE[r.status].color} /> },
              { header: 'Last month', cell: (r) => fmtNumber(r.last) }, { header: 'Change', cell: (r) => (r.change_pct == null ? '—' : sgn(r.change_pct, 1)) },
              { header: 'Centres', cell: (r) => r.centres }, { header: 'Status', cell: (r) => <StatusChip status={r.status} /> }]} />)}
          {pc && <p className="mt-2 text-[11px] text-slate-500">{pc.reading}</p>}
        </section>
        <SectionBoundary name="NIDAAN AI panel" resetKey={dk}><NidaanPanel x={x} /></SectionBoundary>
      </div>

      <section id="enrolment" className="panel mb-5 scroll-mt-24">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-semibold">Population and Aadhaar enrolment</h2>{er && <ReviewChip level={er.level} />}</div>
        <div className="grid gap-5 xl:grid-cols-[1fr_1.3fr]">
          <div>
            <p className="section-title mb-2">How many people, how many Aadhaar holders</p>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              {([['Census 2011 (mapped)', pop?.census_2011_population_mapped], ['Estimate 2025 (mapped)', pop?.estimated_2025_population], ['SECC 2011–12, rural + urban', pop?.secc_population_2011_12], [`Children 0–6, 2025 (${String(pop?.age_0_6_basis ?? '').startsWith('DERIVED') ? 'derived' : 'estimate'})`, pop?.estimated_2025_age_0_6]] as [string, number | null | undefined][]).map(([k, v]) => (
                <div key={k} className="rounded-xl bg-sky-50/60 p-3"><dt className="text-[11px] text-slate-500">{k}</dt><dd className="text-lg font-semibold">{v == null ? 'not available' : fmtNumber(v)}</dd></div>))}
            </dl>
            {hf?.available ? (
              <div className="mt-3 rounded-2xl bg-gradient-to-br from-deep-900 to-deep-700 p-4 text-white shadow-lg">
                <p className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-sky-200">Estimated Aadhaar holders <span className="chip bg-white/15 text-white">estimate · your formula</span></p>
                <p className="mt-1 text-3xl font-bold">{fmtNumber(hf.estimated_holders)}</p>
                <p className="mt-1 text-sm text-sky-100">{fmtNumber(hf.population_2025_estimate)} people (2025 est.) + {fmtNumber(hf.new_enrolments_total)} new enrolments</p>
                <p className="mt-1 text-[11px] text-sky-200">New enrolments {hf.enrolment_period}. Age split: 0–5 {fmtNumber(hf.new_enrolments_by_age.age_0_5)} · 5–17 {fmtNumber(hf.new_enrolments_by_age.age_5_17)} · 18+ {fmtNumber(hf.new_enrolments_by_age.age_18_plus)}.</p>
                {hf.state_check && <p className="mt-2 rounded-lg bg-white/10 px-3 py-2 text-[11px] text-sky-100">Check: adding this up for {hf.state_check.districts_in_sum} of {hf.state_check.districts_in_state} {hf.state_check.state} districts gives {fmtNumber(hf.state_check.sum_of_district_formula)}, which is {hf.state_check.formula_as_share_of_uidai == null ? 'n/a' : `${(hf.state_check.formula_as_share_of_uidai * 100).toFixed(0)}%`} of UIDAI's published state figure.</p>}
                <details className="mt-2 text-[11px] text-sky-100"><summary className="cursor-pointer font-medium underline">Limits of this estimate</summary><ul className="mt-1 list-disc pl-5">{hf.caveats.map((c: string) => <li key={c}>{c}</li>)}</ul></details>
              </div>
            ) : <div className="mt-3 rounded-xl border-2 border-dashed border-sky-200 bg-sky-50/40 p-3"><p className="text-sm font-semibold">Estimated Aadhaar holders: not available</p><p className="mt-1 text-xs text-slate-600">{hf?.reason}</p></div>}
            <p className="mt-2 text-[11px] text-slate-500">Official district holder counts are not in the supplied data. {pop?.holders_in_district?.reason?.split('. ').slice(-1)[0]}</p>
            {pop?.state && <div className="mt-3 rounded-xl bg-white p-3 ring-1 ring-sky-100"><p className="text-[11px] text-slate-500">{pop.state.name} (state level, UIDAI, {pop.state.as_of})</p>
              <p className="text-sm"><strong>{fmtNumber(pop.state.aadhaar_holders_estimated_live)}</strong> estimated live holders for <strong>{fmtNumber(pop.state.projected_population_2025)}</strong> projected people = <strong>{pop.state.penetration_pct}%</strong></p><p className="mt-1 text-[11px] text-slate-500">Counted by current address; can exceed 100%.</p></div>}
            <p className="mt-2 text-[11px] text-slate-500">{pop?.note}</p>
          </div>
          <div>
            <p className="section-title mb-2">New enrolments against population</p>
            {er && er.level !== 'NOT_ASSESSED_NO_POPULATION_DENOMINATOR' && er.enrolments.total != null ? (<>
              <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                {([['Enrolled, last 12 months', fmtNumber(er.enrolments.total)], ['Per 1,000 people', er.per_1000.total_per_1000_estimated_population == null ? 'n/a' : er.per_1000.total_per_1000_estimated_population.toFixed(0)], ['Adults 18+ per 1,000', er.per_1000.age_18_plus_per_1000_estimated_population == null ? 'n/a' : er.per_1000.age_18_plus_per_1000_estimated_population.toFixed(1)], ['Percentile of districts', er.per_1000.percentile_among_districts == null ? 'n/a' : `${Math.round(er.per_1000.percentile_among_districts)}th`]] as [string, string][]).map(([k, v]) => (
                  <div key={k} className="rounded-xl bg-sky-50/60 p-3"><dt className="text-[11px] text-slate-500">{k}</dt><dd className="text-lg font-semibold">{v}</dd></div>))}
              </dl>
              <p className="mt-2 text-xs text-slate-600">By age: 0–5 {fmtNumber(er.enrolments.age_0_5)} · 5–17 {fmtNumber(er.enrolments.age_5_17)} · 18+ {fmtNumber(er.enrolments.age_18_plus)}. India's median is {er.per_1000.total_vs_india_median ? `${(er.per_1000.total_per_1000_estimated_population / er.per_1000.total_vs_india_median).toFixed(0)} per 1,000` : 'n/a'}.</p>
              {er.flags.length > 0 ? (<ul className="mt-3 space-y-1.5">{er.flags.map((f: any) => <li key={f.code} className="flex items-start gap-2 text-sm"><span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-brand-orange" /><span><strong>{FLAG_LABEL[f.code] ?? f.code}.</strong> <span className="text-slate-600">{f.text}.</span></span></li>)}</ul>) : <p className="mt-3 text-sm text-emerald-700">No unusual enrolment signal against other districts.</p>}
              {SAT_LABEL[er.state_saturation_context] && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">{SAT_LABEL[er.state_saturation_context]}.</p>}
            </>) : <Pending title="Not assessed for this district">{er?.denominator_check === 'FAILED_OR_URBAN_DOMINATED' ? 'The population estimate misses city (statutory-town) residents here, so any rate would look falsely high.' : 'The population could not be checked against an independent count.'} Enrolment totals are still in the activity charts.</Pending>}
            <p className="mt-3 text-[11px] leading-relaxed text-slate-500">{er?.reading}</p>
            {er && <details className="mt-2 text-xs text-slate-600"><summary className="cursor-pointer font-medium text-brand">What would be needed to test for fake or duplicate Aadhaars</summary><ul className="mt-1 list-disc pl-5">{er.not_available.map((n: string) => <li key={n}>{n}</li>)}</ul></details>}
          </div>
        </div>
      </section>

      <section id="biometric" className="panel mb-5 scroll-mt-24">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-semibold">Biometric updates</h2><span className="chip bg-sky-50 text-brand">UIDAI biometric master · bands 5–17 and 17+</span></div>
        {bio?.available ? (
          <div className="grid gap-5 xl:grid-cols-[1fr_1.4fr]">
            <div>
              {bio.incomplete_source && <div className="mb-3"><Caveat>The source sheet for this state is cut at Excel's row limit, so these are lower bounds and no rates are shown.</Caveat></div>}
              <dl className="grid grid-cols-2 gap-3 text-sm">
                {([['Updates 5–17 (12 mo)', fmtNumber(bio.bio_5_17 ?? 0)], ['Updates 17+ (12 mo)', fmtNumber(bio.bio_17_plus ?? 0)], ['Share of all updates', bio.share_of_all_updates == null ? 'n/a' : `${(bio.share_of_all_updates * 100).toFixed(0)}%`], ['5–17 per 1,000 people', bio.per_1000_estimated_population.age_5_17 == null ? 'not shown' : bio.per_1000_estimated_population.age_5_17.toFixed(0)], ['Year on year', bio.yoy_same_months_pct == null ? 'n/a' : sgn(bio.yoy_same_months_pct)], ['Percentile of districts (5–17)', bio.percentile_5_17_among_districts == null ? 'n/a' : `${Math.round(bio.percentile_5_17_among_districts)}th`]] as [string, string][]).map(([k, v]) => (
                  <div key={k} className="rounded-xl bg-sky-50/60 p-3"><dt className="text-[11px] text-slate-500">{k}</dt><dd className="text-lg font-semibold">{v}</dd></div>))}
              </dl>
              <p className="mt-2 text-[11px] text-slate-500">{bio.reading}{bio.yoy_months ? ` Year on year compares ${monthLabel(bio.yoy_months[0])}–${monthLabel(bio.yoy_months[1])} with the same months of 2025.` : ''}</p>
            </div>
            <div style={{ height: 260 }} role="img" aria-label="Monthly biometric updates by age band"><ResponsiveContainer width="100%" height="100%"><BarChart data={x.timeline.map((t) => ({ m: monthLabel(t.month), '5–17': t.bio_5_17, '17+': t.bio_17p }))} margin={{ top: 6, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2EEF9" /><XAxis dataKey="m" tick={{ fontSize: 10 }} interval={1} /><YAxis tick={{ fontSize: 10 }} tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} /><Tooltip formatter={(v: any) => fmtNumber(v)} /><Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="5–17" stackId="a" fill="#F28C28" /><Bar dataKey="17+" stackId="a" fill="#0B66C3" /></BarChart></ResponsiveContainer></div>
          </div>
        ) : <Pending title="No biometric update records link to this district">The biometric master has no rows for it.</Pending>}
      </section>

      <section id="demographic" className="panel mb-5 scroll-mt-24">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-semibold">Demographic updates</h2><span className="chip bg-sky-50 text-brand">UIDAI demographic master · bands 5–17 and 17+</span></div>
        {demo?.available ? (
          <div className="grid gap-5 xl:grid-cols-[1fr_1.4fr]">
            <div>
              {demo.incomplete_source && <div className="mb-3"><Caveat>The source sheet for this state is cut at Excel's row limit, so these are lower bounds and no rates are shown.</Caveat></div>}
              <dl className="grid grid-cols-2 gap-3 text-sm">
                {([['Updates 5–17 (12 mo)', fmtNumber(demo.demo_5_17 ?? 0)], ['Updates 17+ (12 mo)', fmtNumber(demo.demo_17_plus ?? 0)], ['Share of all updates', demo.share_of_all_updates == null ? 'n/a' : `${(demo.share_of_all_updates * 100).toFixed(0)}%`], ['17+ per 1,000 people', demo.per_1000_estimated_population.age_17_plus == null ? 'not shown' : demo.per_1000_estimated_population.age_17_plus.toFixed(0)], ['Year on year', demo.yoy_same_months_pct == null ? 'n/a' : sgn(demo.yoy_same_months_pct)], ['Percentile of districts (17+)', demo.percentile_17_plus_among_districts == null ? 'n/a' : `${Math.round(demo.percentile_17_plus_among_districts)}th`]] as [string, string][]).map(([k, v]) => (
                  <div key={k} className="rounded-xl bg-sky-50/60 p-3"><dt className="text-[11px] text-slate-500">{k}</dt><dd className="text-lg font-semibold">{v}</dd></div>))}
              </dl>
              <p className="mt-2 text-[11px] text-slate-500">{demo.reading}{demo.yoy_months ? ` Year on year compares ${monthLabel(demo.yoy_months[0])}–${monthLabel(demo.yoy_months[1])} with the same months of 2025.` : ''}</p>
            </div>
            <div style={{ height: 260 }} role="img" aria-label="Monthly demographic updates by age band"><ResponsiveContainer width="100%" height="100%"><BarChart data={x.timeline.map((t) => ({ m: monthLabel(t.month), '5–17': t.demo_5_17, '17+': t.demo_17p }))} margin={{ top: 6, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2EEF9" /><XAxis dataKey="m" tick={{ fontSize: 10 }} interval={1} /><YAxis tick={{ fontSize: 10 }} tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} /><Tooltip formatter={(v: any) => fmtNumber(v)} /><Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="5–17" stackId="a" fill="#F28C28" /><Bar dataKey="17+" stackId="a" fill="#0B66C3" /></BarChart></ResponsiveContainer></div>
          </div>
        ) : <Pending title="No demographic update records link to this district">The demographic master has no rows for it.</Pending>}
      </section>

      <section id="migration" className="panel mb-5 scroll-mt-24">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-semibold">Migration</h2><span className="chip bg-sky-50 text-brand">Census 2011 · D-01 and D-02</span></div>
        {mg?.available ? (() => {
          const parts: [string, number | null, string][] = [['Born in the same place', mg.born_in_place, '#0B66C3'], ['Elsewhere in the district', mg.born_elsewhere_district, '#12B5FF'], ['Other districts of the state', mg.born_other_districts_state, '#F28C28'], ['Other states', mg.born_other_states, '#B91C1C'], ['Outside India', mg.born_outside_india, '#64748B']];
          const tot = mg.population_2011 || 1;
          return (
            <div className="grid gap-5 xl:grid-cols-[1.2fr_1fr]">
              <div>
                <p className="mb-2 text-sm font-medium">Where residents were born (2011)</p>
                <div className="flex h-5 overflow-hidden rounded-full bg-slate-100" role="img" aria-label="Place of birth of residents">{parts.map(([k, v, c]) => <span key={k} style={{ width: `${(100 * (v ?? 0)) / tot}%`, background: c }} title={`${k}: ${fmtNumber(v ?? 0)}`} />)}</div>
                <ul className="mt-2 grid gap-1 text-xs sm:grid-cols-2">{parts.map(([k, v, c]) => <li key={k} className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: c }} />{k}: <strong>{v == null ? 'n/a' : `${((100 * v) / tot).toFixed(1)}%`}</strong></li>)}</ul>
                <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                  {([['Born elsewhere', mg.not_born_here_share == null ? 'n/a' : `${(mg.not_born_here_share * 100).toFixed(0)}%`], ['Recent movers per 1,000', mg.recent_migrants_per_1000 == null ? 'n/a' : mg.recent_migrants_per_1000.toFixed(0)], ['Born in another state', mg.other_state_born_share == null ? 'n/a' : `${(mg.other_state_born_share * 100).toFixed(1)}%`], ['Recent movers from other states', mg.recent_other_state_share == null ? 'n/a' : `${(mg.recent_other_state_share * 100).toFixed(0)}%`]] as [string, string][]).map(([k, v]) => (
                    <div key={k} className="rounded-xl bg-sky-50/60 p-3"><dt className="text-[11px] text-slate-500">{k}</dt><dd className="text-lg font-semibold">{v}</dd></div>))}
                </dl>
              </div>
              <div>
                <p className="mb-2 text-sm font-medium">Main states recent movers came from</p>
                {mg.top_recent_origin_states?.length ? <ol className="space-y-1.5 text-sm">{mg.top_recent_origin_states.map((o: any, i: number) => <li key={o.state} className="flex justify-between rounded-lg bg-slate-50 px-3 py-2"><span>{i + 1}. {o.state}</span><strong>{fmtNumber(o.persons)}</strong></li>)}</ol> : <p className="text-sm text-slate-500">No origin states recorded.</p>}
                <div className="mt-3"><Caveat>{mg.reading} {mg.reliability === 'DIRECT' ? '' : `These figures describe ${mg.applies_to}.`}</Caveat></div>
              </div>
            </div>
          );
        })() : <Pending title="No Census 2011 migration figures for this district">{mg?.reason ?? 'The migration tables are not loaded.'}</Pending>}
      </section>

      <section id="socioeconomic" className="panel mb-5 scroll-mt-24">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-semibold">Socio-economic backwardness</h2><span className="chip bg-sky-50 text-brand">SECC 2011-12 · rural households</span></div>
        {se?.aspirational?.aspirational && <div className="mb-3 rounded-xl bg-violet-50 p-3 text-sm text-violet-900">Listed by NITI Aayog as an Aspirational District{se.aspirational.note ? ` (${se.aspirational.note})` : ''}. Source: {se.aspirational.source}.</div>}
        {se?.available ? (
          <div className="grid gap-5 xl:grid-cols-[1fr_1fr]">
            <div>
              <div className="mb-3 flex items-end gap-3"><div className="text-4xl font-semibold">{se.index?.toFixed(1)}</div><div className="pb-1 text-sm text-slate-500">of 100 · {({ MOST_BACKWARD_FIFTH: 'most backward fifth of districts', BACKWARD: 'backward', MIDDLE: 'middle', BETTER_OFF: 'better off' } as Record<string, string>)[se.band] ?? se.band}</div></div>
              <ul className="space-y-2 text-sm">{se.indicators.map((i: any) => <li key={i.key}><div className="flex justify-between"><span>{i.label}</span><span className="text-slate-500">{i.share == null ? 'n/a' : `${(i.share * 100).toFixed(0)}% of households`} · worse than {i.percentile == null ? '—' : i.percentile.toFixed(0)}% of districts</span></div>
                <div className="mt-1 h-1.5 rounded-full bg-slate-100"><div className="h-1.5 rounded-full bg-rose-500" style={{ width: `${i.percentile ?? 0}%` }} /></div></li>)}</ul>
            </div>
            <div>
              <p className="mb-2 text-sm font-medium">Most deprived sub-districts (blocks / mandals) of this area</p>
              {se.worst_subdistricts?.length ? <ol className="space-y-1.5 text-sm">{se.worst_subdistricts.map((s: any, i: number) => <li key={s.name + i} className="flex justify-between rounded-lg bg-slate-50 px-3 py-1.5"><span>{i + 1}. {s.name}</span><span className="font-medium">{s.index?.toFixed(1)}</span></li>)}</ol> : <p className="text-sm text-slate-500">No sub-district scores.</p>}
              <div className="mt-3"><Caveat>{se.reading} {se.reliability === 'DIRECT' ? '' : `These figures describe ${se.applies_to}.`}</Caveat></div>
            </div>
          </div>
        ) : <Pending title="No socio-economic index for this district">{se?.reason ?? 'The socio-economic tables are not loaded.'}</Pending>}
      </section>

      <section id="anomaly-check" className="panel mb-5 scroll-mt-24">
        <h2 className="mb-1 text-base font-semibold">Why are there {unusualN === 0 ? 'no' : unusualN} unusual drops or surges?</h2>
        <p className="mb-3 text-xs text-slate-500">A month is flagged only if it fell 25% or more (or rose 50% or more) against the average of the 3 months before, <em>and</em> that move is statistically unusual for this district once the national movement is removed. Moves that are big but ordinary for this district, or that match the national pattern, are listed here but not flagged.</p>
        {cand12.length ? (
          <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs text-slate-500"><th className="py-1">Month</th><th>Change vs 3-month average</th><th>India that month</th><th>Statistical test</th><th>Result</th></tr></thead>
            <tbody>{cand12.map((a: any) => <tr key={a.month} className="border-t border-slate-100"><td className="py-1.5">{monthLabel(a.month)}</td><td className="font-medium">{sgn(a.change_pct, 0)} ({a.kind === 'SURGE' ? 'surge' : 'drop'})</td><td>{a.national_change_pct == null ? 'n/a' : sgn(a.national_change_pct, 0)}</td><td>{a.statistically_unusual ? 'unusual for this district' : `within normal swings (score ${a.robust_z?.toFixed(1)})`}</td><td>{a.statistically_unusual && a.scope === 'DISTRICT_SPECIFIC' ? <span className="chip bg-red-50 text-red-700">flagged</span> : <span className="chip bg-slate-100 text-slate-600">{a.scope === 'COMMON_WITH_NATIONAL' ? 'matches national movement' : 'not flagged'}</span>}</td></tr>)}</tbody></table></div>
        ) : <p className="text-sm text-slate-600">No month in the last 12 moved by 25% or more (down) or 50% or more (up) against its recent average, so there is nothing to test.</p>}
        {last && chg != null && Math.abs(chg) >= 25 && <p className="mt-3 rounded-xl bg-sky-50 p-3 text-xs text-slate-700">The latest month ({monthLabel(last.month)}) is {sgn(chg, 1)} against the previous month, but the test compares with the average of the previous 3 months, which smooths month-to-month noise; on that basis it is not a flagged surge. Use the root-cause report below for a full explanation.</p>}
      </section>

      <section id="rootcause" className="panel mb-5 scroll-mt-24">
        <details>
          <summary className="cursor-pointer text-base font-semibold">Why did activity change? Root-cause report <span className="ml-2 text-xs font-normal text-slate-500">11 parts, evidence-based</span></summary>
          <pre className="mt-3 max-h-[640px] overflow-auto whitespace-pre-wrap rounded-xl bg-slate-50 p-4 text-[13px] leading-relaxed text-slate-800">{buildRootCause(x)}</pre>
        </details>
      </section>

      <section id="connectivity" className="panel mb-5 scroll-mt-24">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-semibold">Financial inclusion and connectivity</h2><span className="chip bg-sky-50 text-brand">Census 2011 · HH-12</span></div>
        {cn?.available ? (
          <>
            <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs text-slate-500"><th className="py-1">Households with…</th><th>This district</th><th>Rural part</th><th>State median</th><th>India median</th><th>Rank among districts</th></tr></thead>
              <tbody>{cn.indicators.map((i: any) => { const f = (v: number | null) => (v == null ? '—' : `${(v * 100).toFixed(1)}%`); return <tr key={i.key} className="border-t border-slate-100"><td className="py-1.5 pr-3">{i.label.replace('Households with ', '')}</td><td className="font-medium">{f(i.value)}</td><td>{f(i.rural_value)}</td><td>{f(i.state_median)}</td><td>{f(i.india_median)}</td><td>{i.percentile == null ? '—' : `higher than ${Math.round(i.percentile)}% of districts`}</td></tr>; })}</tbody></table></div>
            <div className="mt-3 space-y-2"><Caveat>{cn.reading}</Caveat>{cn.reliability !== 'DIRECT' && <Caveat>These figures are for {cn.census_district_name} ({cn.reliability === 'NAME_MATCH' ? 'the 2011 district of the same name' : cn.applies_to}).</Caveat>}</div>
          </>
        ) : <Pending title="No Census 2011 household-asset figures for this district">{cn?.reason ?? 'The connectivity tables are not loaded.'}</Pending>}
      </section>

      <section id="schemes" className="panel mb-5 scroll-mt-24">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-semibold">Schemes and services</h2><span className="chip bg-sky-50 text-brand">NFHS-5 2019-21 · IIPS / MoSPI</span></div>
        {(() => {
          const f = (v: number | null | undefined) => (v == null ? '—' : `${v.toFixed(1)}%`); const dd = sch?.district; const st = (k: string) => sch?.measures?.find((m: any) => m.key === k); const ia = (k: string) => sch?.india?.find((m: any) => m.key === k);
          if (!dd?.available && !sch?.available) return <Pending title="No scheme figures">{dd?.reason ?? sch?.reason ?? 'The scheme tables are not loaded.'}</Pending>;
          const rows: any[] = dd?.available ? dd.measures : sch.measures;
          return (<>
            {!dd?.available && <div className="mb-3"><Pending title="No district-level figures for this district">{dd?.reason}</Pending></div>}
            <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs text-slate-500"><th className="py-1">Measure</th>{dd?.available && <><th>This district NFHS-5</th><th>NFHS-4</th></>}<th>{sch?.state ?? 'State'} NFHS-5</th><th>India NFHS-5</th></tr></thead>
              <tbody>{rows.map((m: any) => <tr key={m.key} className="border-t border-slate-100"><td className="py-1.5 pr-3">{m.label}</td>{dd?.available && <><td className="font-medium">{f(m.nfhs5)}</td><td>{f(m.nfhs4)}</td></>}<td className={dd?.available ? '' : 'font-medium'}>{f(st(m.key)?.nfhs5)}</td><td>{f(ia(m.key)?.nfhs5)}</td></tr>)}</tbody></table></div>
            <div className="mt-3 space-y-2"><Caveat>{dd?.available ? dd.reference : sch.reference}</Caveat>{dd?.boundary_note && <Caveat>{dd.boundary_note}</Caveat>}{dd?.available && dd.match_method === 'ALIAS' && <Caveat>Matched by a reviewed rename: the survey lists this district as “{dd.nfhs_name}”.</Caveat>}</div>
          </>);
        })()}
      </section>

      <SectionBoundary name="Weather" resetKey={dk}><WeatherPanel dk={dk} /></SectionBoundary>

      <div className="mb-5 grid gap-5 xl:grid-cols-[1.35fr_1fr]">
        <section className="panel"><h2 className="mb-1 text-base font-semibold">Pincode-wise activity</h2>
          <p className="mb-3 text-xs text-slate-500">{pc ? `Last complete month (${monthLabel(pc.reference_month)}) against the mean of ${pc.baseline_months.map(monthLabel).join(', ')}. India: ${sgn(pc.national_change_pct, 1)}.` : ''}</p>
          {pc ? <Table<PinRow> rows={pins.slice(0, 8)} rowKey={(r) => r.pin} columns={[
            { header: 'Pincode', cell: (r) => <button onClick={() => { setPin(r.pin); setView('map'); }} className="font-medium text-brand underline">{r.pin}</button> },
            { header: 'Activity trend', cell: (r) => <Sparkline values={r.series} color={STATUS_STYLE[r.status].color} /> },
            { header: 'Change', cell: (r) => <span className={r.change_pct != null && r.change_pct < 0 ? 'font-medium text-red-600' : 'font-medium text-emerald-600'}>{r.change_pct == null ? '—' : sgn(r.change_pct, 1)}</span> },
            { header: 'Centres', cell: (r) => r.centres }, { header: 'Status', cell: (r) => <StatusChip status={r.status} /> }]} /> : <Pending title="Not available">No PIN rows.</Pending>}
          {pc && pc.shown > 8 && <button onClick={() => setView('pins')} className="mt-3 text-sm font-medium text-brand underline">View all {pc.pins_total} pincodes</button>}
        </section>
        <section className="panel"><h2 className="mb-1 text-base font-semibold">Activity trend</h2><p className="mb-2 text-xs text-slate-500">Monthly records. The last month is partial.</p>
          <div style={{ height: 250 }} role="img" aria-label="Monthly enrolment, demographic and biometric activity"><ResponsiveContainer width="100%" height="100%"><LineChart data={tlChart} margin={{ top: 4, right: 12, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#E2EEF9" /><XAxis dataKey="m" tick={{ fontSize: 10 }} interval={2} /><YAxis tick={{ fontSize: 10 }} tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} /><Tooltip formatter={(v: any) => fmtNumber(v)} /><Legend wrapperStyle={{ fontSize: 11 }} />
            <Line dataKey="Enrolment" stroke="#0B66C3" strokeWidth={2} dot={false} /><Line dataKey="Demographic update" stroke="#22A06B" strokeWidth={2} dot={false} /><Line dataKey="Biometric update" stroke="#F28C28" strokeWidth={2} dot={false} /></LineChart></ResponsiveContainer></div>
        </section>
      </div>

      <div className="mb-5 grid gap-5 xl:grid-cols-[1fr_0.9fr_1.2fr]">
        <section className="panel"><h2 className="mb-1 text-base font-semibold">Enrolment by age band</h2><p className="mb-2 text-xs text-slate-500">New enrolments, last 12 complete months.</p>
          {hasEnrol ? <div style={{ height: 210 }} role="img" aria-label="Enrolment by age band"><ResponsiveContainer width="100%" height="100%"><BarChart data={ageData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}><CartesianGrid strokeDasharray="3 3" stroke="#E2EEF9" /><XAxis dataKey="band" tick={{ fontSize: 11 }} /><YAxis tick={{ fontSize: 10 }} tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} /><Tooltip formatter={(v: any) => fmtNumber(v)} /><Bar dataKey="v" name="Enrolments" fill="#0B66C3" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer></div> : <Pending title="No enrolment rows">No enrolment records link to this district.</Pending>}
          <p className="mt-1 text-[11px] text-slate-500">Age bands are UIDAI's (0–5, 5–17, 18+). Gender is not in the supplied files.</p></section>
        <section className="panel"><h2 className="mb-2 text-base font-semibold">Citizen reports</h2>
          <Pending title="Awaiting a citizen-report feed">No complaint or grievance data were supplied, so counts, verification and top issues are not shown rather than estimated. When a feed arrives (date, PIN, category, verified yes/no) it plugs into the PIN map and the evidence checks that already list it as missing.</Pending></section>
        <section className="panel"><div className="mb-2 flex items-center justify-between"><h2 className="text-base font-semibold">Aadhaar centres</h2><span className="text-xs text-slate-500">{x.centre_list?.total ?? 0} listed</span></div>
          {x.centre_list?.rows?.length ? <Table rows={(x.centre_list.rows as any[]).slice(0, 6)} rowKey={(r: any) => r.id} columns={[
            { header: 'Centre', cell: (r: any) => <span className="font-medium">{r.name}</span>, className: 'max-w-[9rem] truncate' }, { header: 'Pincode', cell: (r: any) => r.pin },
            { header: 'Services', cell: (r: any) => <span className="flex gap-1">{SERVICES(r.type).map((s) => <span key={s} className={`chip ${SVC_STYLE[s]}`}>{s}</span>)}</span> }]} /> : <Pending title="No centres listed">None in the centre list for this district.</Pending>}
          <p className="mt-2 text-[11px] text-slate-500">E = enrolment, D = demographic update, B = biometric update (as classified from the centre list). Opening hours and working status are not in the file.</p></section>
      </div>

      <section className="panel mb-5"><h2 className="mb-1 text-base font-semibold">Socio-economic context <span className="chip ml-2 bg-slate-100 text-slate-600">SECC 2011–12</span></h2>
        {sc?.available ? (<>
          <p className="mb-3 text-xs text-slate-500">{sc.reading} Parent 2011 district: {sc.parent_census_district}.</p>
          <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4 xl:grid-cols-6">
            {([['Population (SECC)', fmtNumber(sc.values.secc_population)], ['Urban share', `${(sc.values.secc_urban_share * 100).toFixed(0)}%`], ['Children 0–6', `${(sc.values.secc_children_0_6_share * 100).toFixed(1)}%`], ['Children 1–15', `${(sc.values.secc_children_1_15_share * 100).toFixed(1)}%`], ['Scheduled Castes', `${(sc.values.secc_sc_share * 100).toFixed(1)}%`], ['Scheduled Tribes', `${(sc.values.secc_st_share * 100).toFixed(1)}%`], ['Some education', `${(sc.values.secc_any_education_share * 100).toFixed(0)}%`], ['Graduates', `${(sc.values.secc_graduate_share * 100).toFixed(1)}%`], ['Solid-wall homes', `${(sc.values.secc_solid_wall_share * 100).toFixed(0)}%`]] as [string, string][]).map(([k, v]) => <div key={k} className="rounded-xl bg-sky-50/50 p-3"><dt className="text-[11px] text-slate-500">{k}</dt><dd className="text-lg font-semibold">{v}</dd></div>)}
          </dl><p className="mt-2 text-[11px] text-slate-500">{sc.source}. Context for planning outreach; it does not change the priority score.</p></>) : <Pending title="Not available for this district">{sc?.reason}</Pending>}
      </section>

      <h2 className="mb-3 mt-8 text-lg font-bold">Detailed diagnosis</h2>
      <SectionBoundary name="Detailed sections" resetKey={dk}><DetailedSections x={x} /></SectionBoundary>
    </>
  );
}
