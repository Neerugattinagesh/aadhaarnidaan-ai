import { useIndex } from '@/hooks/useDiagnosis';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import PageHeader from '@/components/ui/PageHeader';
import Panel from '@/components/ui/Panel';
import Table from '@/components/ui/Table';
import Loading from '@/components/ui/Loading';
import { Caveat, Pending, monthLabel } from '@/components/diagnosis/bits';
import { useAsync } from '@/hooks/useAsync';
import { diagnosisApi } from '@/services/diagnosisApi';
import { fmtNumber } from '@/utils/format';
import { MbuDistrictMap, MbuNationalMap, COND_COLOR, type MbuDot } from '@/components/diagnosis/MbuMaps';
import type { MbuRow } from '@/types/diagnosis';
import { coverageText, pinCoverage } from '@/utils/pinCoverage';

const COND: Record<string, { label: string; tone: string; short: string }> = {
  A: { label: 'A · Camp worth considering', tone: 'bg-rose-100 text-rose-800', short: 'Possible demand + access gap' },
  B: { label: 'B · Awareness and capacity first', tone: 'bg-amber-100 text-amber-800', short: 'Possible demand, centres reachable' },
  C: { label: 'C · No extra camp needed', tone: 'bg-emerald-100 text-emerald-800', short: 'Low demand signal, centres reachable' },
  D: { label: 'D · Centre data unavailable', tone: 'bg-slate-200 text-slate-700', short: 'Access cannot be verified' },
  E: { label: 'E · Targeted camp only', tone: 'bg-sky-100 text-sky-800', short: 'Far schools only, update rate normal' },
};
const pct = (v: number | null | undefined, d = 0) => (v == null ? '—' : `${(v * 100).toFixed(d)}%`);
const sg = (v: number | null | undefined) => (v == null ? '—' : `${v > 0 ? '+' : ''}${(v * 100).toFixed(0)}%`);
const CondChip = ({ c }: { c: string }) => <span className={`chip ${COND[c]?.tone ?? ''}`}>{COND[c]?.label ?? c}</span>;
const crumbs = (t: string) => [{ label: 'India', to: '/national' }, { label: 'MBU dashboard', to: '/mbu' }, ...(t ? [{ label: t }] : [])];
const Stat = ({ k, v, sub }: { k: string; v: string; sub?: string }) => <div className="panel-tight"><p className="text-xs text-slate-500">{k}</p><p className="text-2xl font-bold leading-tight">{v}</p>{sub && <p className="text-[11px] text-slate-500">{sub}</p>}</div>;

const MBU_LIMIT = 'Mandatory Biometric Updates are due at ages 5 and 15. The update files only split ages into 5–17 and 17+, so the 5–17 count is a proxy that also contains other updates, and counts are transactions, not unique children. Estimated children are a 2025 estimate for rural villages and census towns. UIDAI MBU counts and single-year ages (Census C-13) are not loaded, so confirmed outstanding MBU cases cannot be given.';

export function MbuNationalPage() {
  const r = useAsync(() => diagnosisApi.mbu(), []); const ix = useIndex(); const nav = useNavigate();
  const [st, setSt] = useState(''); const [cond, setCond] = useState(''); const [sort, setSort] = useState<'students' | 'rate' | 'children'>('students');
  const states = useMemo(() => [...new Set((r.data ?? []).map((x) => x.state))].sort(), [r.data]);
  if (!r.data) return <Loading />;
  const all = r.data, rows = all.filter((x) => (!st || x.state === st) && (!cond || x.condition === cond)).sort((a, b) => sort === 'students' ? (b.far_students ?? -1) - (a.far_students ?? -1) : sort === 'rate' ? (a.bio_5_17_per_1000 ?? 1e9) - (b.bio_5_17_per_1000 ?? 1e9) : (b.children_0_6_est ?? -1) - (a.children_0_6_est ?? -1));
  const sc = (st ? all.filter((x) => x.state === st) : all), n = (c: string) => sc.filter((x) => x.condition === c).length, sum = (f: (x: MbuRow) => number | null) => sc.reduce((a, x) => a + (f(x) ?? 0), 0);
  const geo = new Map((ix.data ?? []).map((i: any) => [i.key, i])); const dots: MbuDot[] = rows.filter((x) => geo.get(x.key)?.lat != null).map((x) => ({ key: x.key, district: x.district, state: x.state, condition: x.condition, lat: geo.get(x.key)!.lat, lon: geo.get(x.key)!.lon, far_students: x.far_students, far_share: x.far_share, bio_per_1000: x.bio_5_17_per_1000, children: x.children_0_6_est }));
  return (
    <>
      <PageHeader title="MBU dashboard" subtitle="Mandatory Biometric Updates (ages 5 and 15): where children may need updates and where school camps could help." crumbs={crumbs('')}
        controls={<><select aria-label="State" className="select" value={st} onChange={(e) => setSt(e.target.value)}><option value="">All states</option>{states.map((s) => <option key={s}>{s}</option>)}</select>
          <select aria-label="Condition" className="select" value={cond} onChange={(e) => setCond(e.target.value)}><option value="">All conditions</option>{Object.entries(COND).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
          <select aria-label="Sort" className="select" value={sort} onChange={(e) => setSort(e.target.value as any)}><option value="students">Most students far from a centre</option><option value="rate">Lowest 5–17 update rate</option><option value="children">Most children 0–6 (est.)</option></select></>} />
      <div className="mb-4"><Caveat>{MBU_LIMIT}</Caveat></div>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Stat k={`Districts ${st ? 'in ' + st : ''}`} v={String(sc.length)} sub={`${n('A')} camp-worthy (A) · ${n('B')} awareness first (B)`} />
        <Stat k="Children 0–6 (estimate)" v={fmtNumber(sum((x) => x.children_0_6_est))} sub="rural villages and census towns" />
        <Stat k="Aadhaar holders (estimate)" v={fmtNumber(sum((x) => x.holders_est))} sub="sum of district estimates (population + new enrolments); UIDAI publishes state totals only" />
        <Stat k="Biometric updates 5–17, 2025" v={fmtNumber(sum((x) => x.bio_5_17_2025))} sub="transactions (proxy for MBU)" />
        <Stat k="Students in large schools far from a centre" v={fmtNumber(sum((x) => x.far_students))} sub="school rolls, not eligible children" />
      </div>
      <Panel title="Map of districts by camp condition" subtitle={`${dots.length} of ${rows.length} districts have a map location. Dot colour = condition; dot size = students in large schools far from a centre. Click a dot to open that district.`}>
        <div className="mb-2 flex flex-wrap gap-3 text-xs">{Object.entries(COND).map(([k, v]) => <span key={k} className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-full" style={{ background: COND_COLOR[k] }} />{v.label}</span>)}</div>
        <MbuNationalMap dots={dots} onSelect={(k) => nav(`/mbu/${encodeURIComponent(k)}`)} />
        <p className="mt-2 text-[11px] text-slate-500">Each dot is one point near the district's median school, not its boundary (no district polygons are loaded).</p>
      </Panel>
      <div className="mt-4" />
      <Panel title={`Districts (${rows.length})`} subtitle="Condition A–E follows the camp rule: demand signal (shortfall, or 5–17 update rate in the lowest national quarter) against access gap (20%+ of students in large schools far from a listed centre, or thin centre coverage).">
        <Table<MbuRow> rows={rows.slice(0, 800)} rowKey={(x) => x.key} maxHeight={640} columns={[
          { header: 'District', cell: (x) => <Link className="font-medium text-brand underline" to={`/mbu/${encodeURIComponent(x.key)}`}>{x.district}</Link> }, { header: 'State', cell: (x) => x.state },
          { header: 'Condition', cell: (x) => <CondChip c={x.condition} /> }, { header: 'Children 0–6 (est.)', cell: (x) => (x.children_0_6_est == null ? '—' : fmtNumber(x.children_0_6_est)) },
          { header: 'Updates 5–17 per 1,000', cell: (x) => (x.bio_5_17_per_1000 == null ? '—' : x.bio_5_17_per_1000.toFixed(1)) }, { header: 'Percentile', cell: (x) => (x.bio_percentile == null ? '—' : x.bio_percentile.toFixed(0)) },
          { header: 'Year on year', cell: (x) => sg(x.yoy) }, { header: 'Students far from centre', cell: (x) => (x.far_students == null ? '—' : `${fmtNumber(x.far_students)} (${pct(x.far_share)})`) },
          { header: 'Centres', cell: (x) => (x.centres == null ? '—' : fmtNumber(x.centres)) }, { header: 'Top school', cell: (x) => x.top_school ?? '—' },
          { header: 'Note', cell: (x) => (x.truncated ? 'update data truncated' : '') }]} />
      </Panel>
    </>
  );
}

export function MbuDistrictPage() {
  const { key = '' } = useParams(); const dk = decodeURIComponent(key); const nav = useNavigate();
  const d = useAsync(() => diagnosisApi.district(dk), [dk]); const idx = useIndex();
  const [layers, setLayers] = useState({ pins: true, centres: true, schools: true, rings: true });
  if (!d.data || !idx.data) return <Loading />;
  const x: any = d.data, mb = x.child_mbu ?? {}, cd = mb.camp_decision, im = x.infrastructure?.metrics ?? {}, hf = x.population?.holders_formula, pins: any[] = x.pincodes?.rows ?? [];
  const tl: any[] = (x.timeline as any[]).filter((t) => !t.partial);
  const chart = tl.map((t) => ({ m: monthLabel(t.month), 'Biometric updates 5–17': t.bio_5_17 ?? null, 'Enrolments 0–5': t.enrol_0_5 ?? null, 'Enrolments 5–17': t.enrol_5_17 ?? null }));
  const siblings = idx.data.filter((r) => r.state === x.state), states = [...new Set(idx.data.map((r) => r.state))].sort();
  const centrePts = ((x.centre_list?.rows ?? []) as any[]).filter((c) => c.lat != null && c.lon != null);
  const cands: any[] = mb.camp_candidates ?? [], truncated = ['Tamil Nadu', 'Uttar Pradesh'].includes(x.state);
  return (
    <>
      <PageHeader title={`MBU dashboard · ${x.district}`} subtitle={`${x.state}. Children, biometric updates, centres and schools: who may need an update and where a camp could help.`} crumbs={[...crumbs(x.district)]}
        controls={<><select aria-label="State" className="select" value={x.state} onChange={(e) => { const f = idx.data!.find((r) => r.state === e.target.value); if (f) nav(`/mbu/${encodeURIComponent(f.key)}`); }}>{states.map((s) => <option key={s}>{s}</option>)}</select>
          <select aria-label="District" className="select" value={x.key} onChange={(e) => nav(`/mbu/${encodeURIComponent(e.target.value)}`)}>{siblings.map((r) => <option key={r.key} value={r.key}>{r.district}</option>)}</select>
          <Link to={`/diagnosis/${encodeURIComponent(x.key)}#rootcause`} className="rounded-xl border border-sky-100 bg-white px-3 py-2 text-xs font-semibold text-brand shadow-sm hover:bg-sky-50">Root-cause report</Link></>} />
      {truncated && <div className="mb-3"><Caveat>The update files for {x.state} are cut at Excel's row limit, so biometric update counts here are lower bounds and rates are not shown.</Caveat></div>}
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat k="Children 0–6 (estimate)" v={fmtNumber(x.headline?.estimated_2025_age_0_6 ?? null)} sub="2025 estimate, not a count" />
        <Stat k="Aadhaar holders (estimate)" v={hf?.available ? fmtNumber(hf.estimated_holders) : 'n/a'} sub={hf?.available ? `${fmtNumber(hf.population_2025_estimate)} people + ${fmtNumber(hf.new_enrolments_total)} new enrolments` : undefined} />
        <Stat k="New child enrolments (0–5 / 5–17)" v={hf?.available ? `${fmtNumber(hf.new_enrolments_by_age.age_0_5)} / ${fmtNumber(hf.new_enrolments_by_age.age_5_17)}` : 'n/a'} sub={hf?.available ? hf.enrolment_period : undefined} />
        <Stat k="Biometric updates 5–17, 2025" v={fmtNumber(mb.bio_updates_5_17_2025 ?? null)} sub={mb.proxy_bio_updates_5_17_per_1000_pop_2025 != null ? `${mb.proxy_bio_updates_5_17_per_1000_pop_2025.toFixed(1)} per 1,000 people · percentile ${mb.proxy_percentile?.toFixed(0)} · ${sg(mb.yoy_same_months)} year on year` : undefined} />
        <Stat k="Aadhaar centres" v={x.headline?.centres == null ? 'n/a' : fmtNumber(x.headline.centres)} sub={(() => { const cv = pinCoverage(x); return cv.active ? `${coverageText(cv)} active PINs have one${cv.partial ? '' : ` (${Math.round((cv.withCentre / cv.active) * 100)}%)`}` : undefined; })()} />
        <Stat k="Large schools far from a centre" v={im.large_schools != null ? `${fmtNumber(im.large_schools_far_from_centre)} of ${fmtNumber(im.large_schools)}` : 'n/a'} sub="5 km or more from the nearest listed centre" />
        <Stat k="Students in those schools" v={fmtNumber(im.students_in_far_large_schools ?? null)} sub={im.far_students_share != null ? `${pct(im.far_students_share)} of students in large schools` : undefined} />
        <Stat k="Camp-candidate schools" v={String(cands.length)} sub="largest schools far from a centre" />
      </div>
      <Panel title="Map: centres, PINs and camp-candidate schools" subtitle="Orange schools are the largest ones 5 km or more from a listed centre; the dashed ring is that 5 km distance. Blue dots are listed centres; PIN circles show activity status.">
        <div className="mb-2 flex flex-wrap gap-4 text-xs">{([['pins', 'PIN activity'], ['centres', 'Aadhaar centres'], ['schools', 'Camp-candidate schools'], ['rings', '5 km rings']] as const).map(([k, l]) => <label key={k} className="flex items-center gap-1.5"><input type="checkbox" checked={layers[k]} onChange={(e) => setLayers({ ...layers, [k]: e.target.checked })} />{l}</label>)}</div>
        <MbuDistrictMap data={{ pins: pins as any, centres: centrePts, schools: cands.filter((c) => c.lat != null && c.lon != null), fallback: x.centroid }} layers={layers} />
        <p className="mt-2 text-[11px] text-slate-500">{centrePts.length} centre{centrePts.length === 1 ? '' : 's'} shown{(x.centre_list?.total ?? 0) > centrePts.length ? ` of ${fmtNumber(x.centre_list.total)} listed (the rest have no map location or are not in the sample)` : ''}. Only the {cands.length} largest far schools are mapped. Distances are straight-line to the nearest listed centre; whether a centre is open is not known. No PIN or district boundaries are loaded.</p>
      </Panel>
      <div className="mt-4" />
      <Panel title="Camp decision" subtitle="Rule from the brief: demand signal against access gap.">
        {cd ? (<div className="space-y-2 text-sm"><p><CondChip c={cd.code} /></p><p>{cd.text}</p>
          <ul className="list-disc pl-5 text-xs text-slate-600"><li>Demand signal: <strong>{cd.demand_signal ? 'met' : 'not met'}</strong> (shortfall flag, or 5–17 update rate in the lowest national quarter; here percentile {mb.proxy_percentile?.toFixed(0) ?? 'n/a'}).</li><li>Access gap: <strong>{cd.access_gap ? 'met' : 'not met'}</strong> (20% or more of students in large schools far from a centre: {pct(im.far_students_share)}; or thin centre coverage).</li></ul>
          <p className="text-xs text-slate-500">Centre status, capacity, appointments and awareness are not in the data. This is an option for a person to decide, not a verdict; estimated demand is not confirmed outstanding MBU cases.</p></div>) : <Pending title="Not computed">Re-run the pipeline.</Pending>}
      </Panel>
      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Panel title="Child activity by month" subtitle="Complete months only.">
          <div className="h-64"><ResponsiveContainer width="100%" height="100%"><LineChart data={chart}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="m" tick={{ fontSize: 10 }} interval={2} /><YAxis tick={{ fontSize: 10 }} tickFormatter={(v) => fmtNumber(v)} /><Tooltip formatter={(v: number) => fmtNumber(v)} /><Legend wrapperStyle={{ fontSize: 11 }} />
            <Line type="monotone" dataKey="Biometric updates 5–17" stroke="#0B66C3" strokeWidth={2} dot={false} connectNulls={false} /><Line type="monotone" dataKey="Enrolments 0–5" stroke="#12B5FF" strokeWidth={2} dot={false} /><Line type="monotone" dataKey="Enrolments 5–17" stroke="#F58220" strokeWidth={2} dot={false} /></LineChart></ResponsiveContainer></div>
        </Panel>
        <Panel title="Schools where a camp would help most" subtitle="Largest schools 5 km or more from a listed centre. Student numbers are school rolls, not eligible children.">
          {cands.length ? <Table<any> rows={cands} rowKey={(c) => c.school + c.pin} maxHeight={260} columns={[{ header: 'School', cell: (c) => c.school }, { header: 'PIN', cell: (c) => c.pin }, { header: 'Students', cell: (c) => fmtNumber(c.students) }, { header: 'km to centre', cell: (c) => Number(c.km_to_nearest_centre).toFixed(1) }]} /> : <Pending title="No camp-candidate schools">No large school is 5 km or more from a listed centre, or school data is missing.</Pending>}
        </Panel>
      </div>
      <div className="mt-4"><Panel title={`PIN codes (${pins.length})`} subtitle="Last complete month against the mean of the 3 months before; all activity types together.">
        <Table<any> rows={[...pins].sort((a, b) => (b.vol12 ?? 0) - (a.vol12 ?? 0))} rowKey={(p) => p.pin} maxHeight={320} columns={[{ header: 'PIN', cell: (p) => p.pin }, { header: 'Status', cell: (p) => String(p.status).replace(/_/g, ' ').toLowerCase() }, { header: 'Change', cell: (p) => (p.change_pct == null ? '—' : `${p.change_pct > 0 ? '+' : ''}${p.change_pct.toFixed(0)}%`) }, { header: 'Centres', cell: (p) => p.centres ?? 0 }, { header: '12-month volume', cell: (p) => fmtNumber(p.vol12) }, { header: 'Camp-candidate schools', cell: (p) => cands.filter((c) => c.pin === p.pin).length || '—' }]} />
      </Panel></div>
      <div className="mt-4"><Caveat>{MBU_LIMIT}</Caveat></div>
    </>
  );
}
