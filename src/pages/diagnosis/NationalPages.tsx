import { useIndex, useNational } from '@/hooks/useDiagnosis';
import { useMemo, useState, type ReactNode } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { stateSlug } from '@/services/searchIndex';
import { Download } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import PageHeader from '@/components/ui/PageHeader';
import Panel from '@/components/ui/Panel';
import Table, { type Column } from '@/components/ui/Table';
import Loading, { EmptyState } from '@/components/ui/Loading';
import MapView from '@/components/map/MapView';
import { TIER_COLOR, Caveat, FLAG_LABEL, Pending, ReviewChip, SAT_LABEL, StatusChip, TierBadge, ACTION_LABEL, COMPONENT_LABEL, monthLabel } from '@/components/diagnosis/bits';
import { useAsync } from '@/hooks/useAsync';
import { diagnosisApi } from '@/services/diagnosisApi';
import { fmtNumber } from '@/utils/format';
import type { SchemeDistRow, SchemeRow, SocioRow, MigRow, DemoRow, BioRow, EnrolRow, AnomalyRow, FlagRow, ForecastRow, IndexRow, RecRow } from '@/types/diagnosis';

const sgn = (n: number | null | undefined, d = 0) => (n == null || !isFinite(n) ? 'n/a' : `${n > 0 ? '+' : ''}${n.toFixed(d)}%`);
const dlink = (key: string, label: string, q = '') => <Link className="font-medium text-brand underline" to={`/diagnosis/${encodeURIComponent(key)}${q}`}>{label}</Link>;
const crumbs = (t: string) => [{ label: 'India', to: '/national' }, { label: 'District diagnosis', to: '/diagnosis' }, { label: t }];

function useStates(rows: { state: string }[]) { return useMemo(() => [...new Set(rows.map((r) => r.state))].sort(), [rows]); }
function StateSelect({ states, value, onChange }: { states: string[]; value: string; onChange: (v: string) => void }) {
  return <select aria-label="Filter by state" className="select" value={value} onChange={(e) => onChange(e.target.value)}><option value="">All states</option>{states.map((s) => <option key={s}>{s}</option>)}</select>;
}
export function downloadCsv(name: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  const cols = Object.keys(rows[0]); const esc = (v: unknown) => { const s = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const blob = new Blob([[cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); URL.revokeObjectURL(a.href);
}
function Page({ title, subtitle, children, controls }: { title: string; subtitle: string; children: ReactNode; controls?: ReactNode }) {
  return <><PageHeader title={title} subtitle={subtitle} crumbs={crumbs(title)} controls={controls} />{children}</>;
}

export function DistrictRedirect() {
  const idx = useIndex();
  if (!idx.data) return <Loading />;
  let last: string | null = null; try { last = localStorage.getItem('nidaan.lastDistrict'); } catch { /* ignore */ }
  const k = last && idx.data.some((r) => r.key === last) ? last : (idx.data.find((r) => r.rank === 1) ?? idx.data[0]).key;
  return <Navigate to={`/diagnosis/${encodeURIComponent(k)}`} replace />;
}

export function PincodePage() {
  const flags = useAsync(() => diagnosisApi.pinFlags(), []); const pinIdx = useAsync(() => diagnosisApi.pinIndex(), []); const nav = useNavigate();
  const [q, setQ] = useState(''); const [st, setSt] = useState(''); const [status, setStatus] = useState('');
  const rows = flags.data ?? []; const states = useStates(rows);
  const f = rows.filter((r) => (!st || r.state === st) && (!status || r.status === status) && (!q || r.pin.startsWith(q))).sort((a, b) => (a.change_pct ?? 0) - (b.change_pct ?? 0));
  const found = q.length === 6 && pinIdx.data?.[q];
  if (flags.loading) return <Loading />;
  return (
    <Page title="Pincode Intelligence" subtitle="PIN codes whose update activity fell sharply in the last complete month."
      controls={<><input value={q} onChange={(e) => setQ(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="Search pincode" aria-label="Search pincode" className="select w-40 font-normal" inputMode="numeric" /><StateSelect states={states} value={st} onChange={setSt} />
        <select aria-label="Status" className="select" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">High priority + review</option><option value="HIGH_PRIORITY">High priority</option><option value="REVIEW">Review</option></select></>}>
      <div className="mb-4"><Caveat>A PIN is flagged only if it fell at least 25% (high priority) or 10% (review) and at least 10 points more than India, and had at least 30 updates a month before. Tamil Nadu and Uttar Pradesh PINs are not assessed (incomplete source). Only each district's 80 busiest PINs are listed. PIN boundaries and complaint data are not available.</Caveat></div>
      {found && <div className="panel mb-4 flex items-center justify-between"><p className="text-sm">PIN <strong>{q}</strong> belongs to {dlink(String(found), String(found).split('|')[1].replace(/-/g, ' '), `?pin=${q}`)} in the update records.</p><button className="text-sm font-medium text-brand underline" onClick={() => nav(`/diagnosis/${encodeURIComponent(String(found))}?pin=${q}`)}>Open on map</button></div>}
      <Panel title={`Flagged PIN codes (${fmtNumber(f.length)})`} subtitle="Sorted by size of the fall.">
        {f.length === 0 ? <EmptyState title="No PIN matches" /> : <Table<FlagRow> rows={f.slice(0, 400)} rowKey={(r) => r.pin + r.key} maxHeight={620} columns={[
          { header: 'Pincode', cell: (r) => dlink(r.key, r.pin, `?pin=${r.pin}`) }, { header: 'District', cell: (r) => r.district }, { header: 'State', cell: (r) => r.state },
          { header: 'Last month', cell: (r) => fmtNumber(r.last) }, { header: 'Baseline (3-mo mean)', cell: (r) => fmtNumber(r.baseline) },
          { header: 'Change', cell: (r) => <span className="font-medium text-red-600">{r.change_pct == null ? '—' : sgn(r.change_pct, 1)}</span> }, { header: 'Centres', cell: (r) => r.centres }, { header: 'Status', cell: (r) => <StatusChip status={r.status} /> }]} />}
      </Panel>
    </Page>
  );
}

export function AnomalyPage() {
  const a = useAsync(() => diagnosisApi.anomalies(), []); const [st, setSt] = useState(''); const [oc, setOc] = useState('');
  const rows = a.data ?? []; const states = useStates(rows); if (!a.data) return <Loading />;
  const f = rows.filter((r) => (!st || r.state === st) && (!oc || r.outcome === oc));
  return (
    <Page title="Anomaly Investigation" subtitle="Unusual district-specific drops, and what the evidence says about each."
      controls={<><StateSelect states={states} value={st} onChange={setSt} /><select aria-label="Outcome" className="select" value={oc} onChange={(e) => setOc(e.target.value)}><option value="">All outcomes</option><option value="UNEXPLAINED_MANUAL_REVIEW">Unexplained</option><option value="EXPLAINED_BY_EVIDENCE">Explained by evidence</option></select></>}>
      <div className="mb-4"><Caveat>A drop is investigated when it is at least 25% below the trailing three-month mean, statistically unusual for the district (robust z ≤ −2.5) and not just the national movement. “Explained” means one hypothesis is supported by at least 60% weighted evidence; it is not proof.</Caveat></div>
      <Panel title={`Investigated drops (${f.length})`} subtitle="Unexplained first.">
        <Table<AnomalyRow> rows={f} rowKey={(r) => r.key + r.month} maxHeight={640} columns={[
          { header: 'District', cell: (r) => dlink(r.key, r.district) }, { header: 'State', cell: (r) => r.state }, { header: 'Month', cell: (r) => monthLabel(r.month) },
          { header: 'Updates', cell: (r) => fmtNumber(r.value) }, { header: 'vs recent avg', cell: (r) => <span className="font-medium text-red-600">{sgn(r.change_pct)}</span> }, { header: 'India', cell: (r) => sgn(r.national_change_pct) },
          { header: 'Severity', cell: (r) => r.severity.toLowerCase() },
          { header: 'Outcome', cell: (r) => (r.outcome === 'EXPLAINED_BY_EVIDENCE' ? <span className="chip bg-emerald-50 text-emerald-700">{r.best} · {Math.round((r.best_confidence ?? 0) * 100)}%</span> : <span className="chip bg-orange-50 text-orange-700">Unexplained</span>) }]} />
      </Panel>
    </Page>
  );
}

export function ForecastPage() {
  const f = useAsync(() => diagnosisApi.forecasts(), []); const [st, setSt] = useState(''); const [risk, setRisk] = useState(true);
  const states = useStates(f.data ?? []); if (!f.data) return <Loading />;
  const rows = f.data.filter((r) => (!st || r.state === st) && (!risk || r.decline_risk)).sort((a, b) => a.change_pct - b.change_pct);
  return (
    <Page title="Demand Forecast" subtitle="Expected update activity for the next three months, by district."
      controls={<><StateSelect states={states} value={st} onChange={setSt} /><label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-brand" checked={risk} onChange={(e) => setRisk(e.target.checked)} />Decline risk only</label></>}>
      <div className="mb-4"><Caveat>Forecasts exist only for districts where a model beat a naive baseline in back-testing; others show nothing rather than a weak guess. Ranges are empirical 80% intervals. “Demand” here means recorded updates, not appointments or waiting time.</Caveat></div>
      <Panel title={`Districts (${rows.length})`} subtitle="Sorted by expected change against the last three months.">
        <Table<ForecastRow> rows={rows} rowKey={(r) => r.key} maxHeight={640} columns={[
          { header: 'District', cell: (r) => dlink(r.key, r.district) }, { header: 'State', cell: (r) => r.state }, { header: 'Expected next month', cell: (r) => (r.next_month == null ? '—' : fmtNumber(r.next_month)) },
          { header: 'Avg change', cell: (r) => <span className={`font-medium ${r.change_pct < 0 ? 'text-red-600' : 'text-emerald-600'}`}>{sgn(r.change_pct, 1)}</span> }, { header: 'Chance of ≥25% drop', cell: (r) => `${Math.round(r.max_p_drop_25pct * 100)}%` },
          { header: 'Signal', cell: (r) => (r.decline_risk ? <span className="chip bg-orange-50 text-orange-700">Decline risk</span> : <span className="chip bg-emerald-50 text-emerald-700">No decline signal</span>) }, { header: 'Priority', cell: (r) => <TierBadge tier={r.tier} /> }]} />
      </Panel>
    </Page>
  );
}

export function CitizenReportsPage() {
  return (
    <Page title="Citizen Reports" subtitle="Complaints and grievances linked to PIN codes and centres.">
      <div className="panel mx-auto max-w-3xl">
        <Pending title="No citizen-report feed has been supplied">The mock-ups for this project show report counts, verification and top issues. None of those numbers exist in the supplied datasets, so this page shows no counts and nothing was invented.</Pending>
        <h2 className="mt-5 text-base font-semibold">What the system needs</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700"><li>One row per report with date, PIN code (or centre ID), category, and a verified yes/no flag.</li><li>A consistent category list, for example service unavailable, staff unavailable, long waiting time, technical issue, biometric device not working.</li><li>No names, Aadhaar numbers or phone numbers. Personal data must be removed before loading.</li></ul>
        <h2 className="mt-5 text-base font-semibold">What happens once it is added</h2>
        <p className="mt-2 text-sm text-slate-700">The “Service disruption at centres” hypothesis in the Evidence step becomes testable, a complaints layer is enabled on the district map, and the district KPI cards show real counts.</p>
      </div>
    </Page>
  );
}

export function EvidencePage() {
  const a = useAsync(() => diagnosisApi.anomalies(), []); const nat = useNational();
  if (!a.data || !nat.data) return <Loading />;
  const names: Record<string, string> = { NATIONAL: 'National or seasonal pattern', DATA: 'Data artefact', WEATHER: 'Weather disruption', INFRA: 'Network or centre capacity', MIGRATION: 'Migration (state-level context)', POLICY: 'Scheme or camp effect', SERVICE: 'Service disruption at centres' };
  const order = ['SUPPORTED', 'PLAUSIBLE', 'WEAK', 'INSUFFICIENT_EVIDENCE'];
  const tally: Record<string, any>[] = Object.keys(names).map((id) => { const c: Record<string, number> = {}; a.data!.forEach((r) => { const v = r.verdicts[id]; if (v) c[v] = (c[v] ?? 0) + 1; }); return { id, name: names[id], ...c }; });
  const need: Record<string, string> = { WEATHER: 'Weather data (Open-Meteo connector provided, not yet run)', MIGRATION: 'District-level migration or address-change data', POLICY: 'Scheme / DBT rollout and camp calendars', SERVICE: 'Centre uptime and transaction-failure logs' };
  return (
    <Page title="Evidence Explorer" subtitle={`How each possible explanation fared across ${a.data.length} investigated drops.`}>
      <div className="mb-4"><Caveat>Verdicts: supported (≥60% weighted evidence), plausible (≥35%), weak, or insufficient evidence when less than half of the needed data exists. Missing data is never counted as support or as rejection.</Caveat></div>
      <div className="grid gap-5 xl:grid-cols-2">
        <Panel title="Explanations tested" subtitle="Number of drops by verdict">
          <Table rows={tally} rowKey={(r) => r.id} columns={[{ header: 'Explanation', cell: (r) => <strong>{r.name}</strong> }, ...order.map((o) => ({ header: o.replace(/_/g, ' ').toLowerCase(), cell: (r: any) => r[o] ?? 0 })) as Column<any>[]]} />
        </Panel>
        <Panel title="Evidence still missing" subtitle="Datasets that would make more hypotheses testable">
          <ul className="space-y-2 text-sm">{Object.entries(need).map(([k, v]) => <li key={k} className="flex justify-between gap-3 rounded-xl bg-slate-50 px-3 py-2"><span>{v}</span><span className="chip bg-slate-100 text-slate-600">{tally.find((t) => t.id === k)?.INSUFFICIENT_EVIDENCE ?? 0} drops affected</span></li>)}</ul>
          <p className="mt-3 text-xs text-slate-500">Open any district to see the item-by-item evidence for each drop. <Link className="text-brand underline" to="/diagnosis/anomalies">Anomaly list</Link></p>
        </Panel>
      </div>
    </Page>
  );
}

export function RecommendationsPage() {
  const r = useAsync(() => diagnosisApi.recommendations(), []); const [st, setSt] = useState(''); const [code, setCode] = useState(''); const [tier, setTier] = useState('');
  const states = useStates(r.data ?? []); if (!r.data) return <Loading />; const codes = [...new Set(r.data.map((x) => x.code))].sort();
  const f = r.data.filter((x) => (!st || x.state === st) && (!code || x.code === code) && (!tier || x.tier === tier)).sort((a, b) => a.priority - b.priority);
  return (
    <Page title="Recommendations" subtitle="Hypotheses for people to check. None is a decision."
      controls={<><StateSelect states={states} value={st} onChange={setSt} /><select aria-label="Action" className="select" value={code} onChange={(e) => setCode(e.target.value)}><option value="">All actions</option>{codes.map((c) => <option key={c} value={c}>{ACTION_LABEL(c)}</option>)}</select>
        <select aria-label="Priority tier" className="select" value={tier} onChange={(e) => setTier(e.target.value)}><option value="">All tiers</option>{['CRITICAL', 'HIGH', 'MODERATE', 'LOW'].map((t) => <option key={t}>{t}</option>)}</select></>}>
      <Panel title={`Suggested actions (${fmtNumber(f.length)})`} subtitle="Sorted by action priority. Every row needs human confirmation before anything is done.">
        <Table<RecRow> rows={f.slice(0, 500)} rowKey={(x) => x.key + x.code} maxHeight={640} columns={[
          { header: 'District', cell: (x) => dlink(x.key, x.district) }, { header: 'State', cell: (x) => x.state }, { header: 'Tier', cell: (x) => <TierBadge tier={x.tier} /> }, { header: 'Suggested step', cell: (x) => x.title, className: 'max-w-md' },
          { header: 'Evidence', cell: (x) => x.evidence_strength.toLowerCase() }, { header: 'Decision', cell: () => <span className="chip bg-amber-50 text-amber-800">Human required</span> }]} />
        {f.length > 500 && <p className="mt-2 text-xs text-slate-500">Showing the first 500. Use the filters.</p>}
      </Panel>
    </Page>
  );
}

export function ReportsPage() {
  const idx = useIndex(); const an = useAsync(() => diagnosisApi.anomalies(), []); const fl = useAsync(() => diagnosisApi.pinFlags(), []); const rc = useAsync(() => diagnosisApi.recommendations(), []); const fc = useAsync(() => diagnosisApi.forecasts(), []);
  const items: { name: string; desc: string; file: string; rows: Record<string, unknown>[] | undefined }[] = [
    { name: 'District priority list', desc: 'Score, tier, rank, six components, drivers, data confidence for every district.', file: 'district_priority.csv', rows: idx.data?.map((r: IndexRow) => ({ rank: r.rank, state: r.state, district: r.district, dcri: r.dcri, tier: r.tier, status: r.status, data_confidence: r.data_confidence, ...Object.fromEntries(Object.entries(r.components).map(([k, v]) => [`c_${k}`, v])), drivers: r.drivers.join('; '), pins_high_priority: r.pins_high_priority, top_action: r.top_action, estimated_holders_pop_plus_new_enrolment: r.holders_formula, enrolment_review: r.enrol_review })) },
    { name: 'Investigated anomalies', desc: 'Every investigated drop with its best-supported explanation.', file: 'anomalies.csv', rows: an.data as unknown as Record<string, unknown>[] },
    { name: 'Flagged PIN codes', desc: 'High-priority and review PINs.', file: 'pin_flags.csv', rows: fl.data as unknown as Record<string, unknown>[] },
    { name: 'Forecasts', desc: 'Three-month outlook per district where a model beat the baseline.', file: 'forecasts.csv', rows: fc.data as unknown as Record<string, unknown>[] },
    { name: 'Recommendations', desc: 'All suggested next steps (hypotheses).', file: 'recommendations.csv', rows: rc.data as unknown as Record<string, unknown>[] }];
  return (
    <Page title="Reports" subtitle="Download the analysis as spreadsheets (CSV).">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{items.map((i) => (
        <div key={i.file} className="panel flex flex-col"><h2 className="text-base font-semibold">{i.name}</h2><p className="mt-1 flex-1 text-sm text-slate-600">{i.desc}</p>
          <button disabled={!i.rows} onClick={() => i.rows && downloadCsv(i.file, i.rows)} className="mt-4 inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-deep-800 to-brand py-2.5 text-sm font-semibold text-white disabled:opacity-50"><Download size={16} aria-hidden /> Download {i.file}</button>
          <p className="mt-1 text-[11px] text-slate-500">{i.rows ? `${fmtNumber(i.rows.length)} rows` : 'loading…'}</p></div>))}</div>
      <p className="mt-4 text-xs text-slate-500">Population figures are estimates; reports carry the same limits as the screens. SECC-derived context is licensed CC BY-NC-SA 4.0 (non-commercial).</p>
    </Page>
  );
}

export function AuditPage() {
  const nat = useNational(); const br = useAsync(() => diagnosisApi.buildReport(), []);
  if (!nat.data || !br.data) return <Loading />; const n = nat.data;
  return (
    <Page title="Audit Logs" subtitle="What produced these numbers: versions, thresholds and how records were linked.">
      <div className="grid gap-5 xl:grid-cols-2">
        <Panel title="Pipeline run"><dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-sm"><dt className="text-slate-500">Version</dt><dd>{n.version}</dd><dt className="text-slate-500">Built (UTC)</dt><dd>{n.built_utc}</dd><dt className="text-slate-500">Districts</dt><dd>{n.districts} ({n.ranked} ranked)</dd><dt className="text-slate-500">Months in data</dt><dd>{n.months[0]} to {n.months[n.months.length - 1]} (partial: {n.partial_months.join(', ')})</dd><dt className="text-slate-500">Not ranked</dt><dd>{n.truncated_states.join(', ')} (source cut at Excel's row limit)</dd><dt className="text-slate-500">Weather loaded</dt><dd>{n.weather_loaded ? 'yes' : 'no'}</dd></dl></Panel>
        <Panel title="Rules and thresholds" subtitle="Editable in pipeline/config.py"><pre className="max-h-72 overflow-auto rounded-xl bg-slate-900 p-3 text-xs text-sky-100">{JSON.stringify(n.thresholds, null, 1)}</pre></Panel>
        <Panel title="Record linking (base build)" className="xl:col-span-2"><pre className="max-h-80 overflow-auto rounded-xl bg-slate-900 p-3 text-xs text-sky-100">{JSON.stringify(br.data, null, 1)}</pre></Panel>
        <Panel title="Extras build (enrolment master, PIN level, SECC)" className="xl:col-span-2"><pre className="max-h-80 overflow-auto rounded-xl bg-slate-900 p-3 text-xs text-sky-100">{JSON.stringify(n.extras, null, 1)}</pre></Panel>
      </div>
    </Page>
  );
}

export function SettingsPage() {
  const nat = useNational();
  if (!nat.data) return <Loading />; const n = nat.data;
  return (
    <Page title="Settings" subtitle="Read-only view of how the analysis is configured.">
      <div className="grid gap-5 xl:grid-cols-2">
        <Panel title="Priority score weights" subtitle="Change them in pipeline/config.py and re-run the pipeline.">
          <Table rows={Object.entries(n.weights)} rowKey={(r) => r[0]} columns={[{ header: 'Component', cell: (r) => COMPONENT_LABEL[r[0]] ?? r[0] }, { header: 'Weight', cell: (r) => `${Math.round((r[1] as number) * 100)}%` }]} /></Panel>
        <Panel title="Data mode"><p className="text-sm text-slate-700"><strong>Public data mode.</strong> Only the supplied public and administrative datasets are used. No personal Aadhaar information, no authentication logs, and no citizen identities are loaded. The demo login accepts any ID with an 8+ character password; connect your single sign-on before using real accounts.</p></Panel>
      </div>
    </Page>
  );
}

export function EnrolmentReviewPage() {
  const r = useAsync(() => diagnosisApi.enrolmentReview(), []); const nat = useNational();
  const [st, setSt] = useState(''); const [lv, setLv] = useState('REVIEW'); const [fg, setFg] = useState('');
  const states = useStates(r.data ?? []); if (!r.data || !nat.data) return <Loading />;
  const rep = nat.data.enrolment_review_report as any;
  const f = r.data.filter((x) => (!st || x.state === st) && (!lv || x.level === lv) && (!fg || x.flags.includes(fg))).sort((a, b) => (b.adult_vs_median ?? 0) - (a.adult_vs_median ?? 0));
  return (
    <Page title="Enrolment Review" subtitle="Districts where new enrolments look high against population. A review queue, not a list of fraud."
      controls={<><StateSelect states={states} value={st} onChange={setSt} /><select aria-label="Level" className="select" value={lv} onChange={(e) => setLv(e.target.value)}><option value="">Review + watch</option><option value="REVIEW">Review only</option><option value="WATCH">Watch only</option></select>
        <select aria-label="Signal" className="select" value={fg} onChange={(e) => setFg(e.target.value)}><option value="">All signals</option>{Object.entries(FLAG_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></>}>
      <div className="mb-4 space-y-2">
        <Caveat><strong>This cannot show whether any Aadhaar is fake.</strong> It shows where recorded new enrolments are unusually high for the estimated population compared with other districts. Births, backlog clearing, camps, migration and a low population estimate all do this. Checking for fake or duplicate Aadhaars needs UIDAI's own biometric de-duplication, operator and rejection records, which were not supplied.</Caveat>
        <Caveat>Population is the rural + census-town estimate. Only districts whose population could be checked against the SECC 2011–12 count are assessed ({rep ? rep.districts_assessed : '…'} of {nat.data.districts}); city districts are skipped because their population is missing and the rate would look falsely high. There are no Aadhaar-holder counts below state level, so state saturation is shown as context.</Caveat>
      </div>
      <Panel title={`Districts (${f.length})`} subtitle={`Enrolments in the last 12 complete months (${rep?.window_months?.[0]} to ${rep?.window_months?.[11]}), exact duplicate rows removed. Sorted by adult enrolment against the India median.`}>
        <Table<EnrolRow> rows={f} rowKey={(x) => x.key} maxHeight={660} columns={[
          { header: 'District', cell: (x) => dlink(x.key, x.district, '#enrolment') }, { header: 'State', cell: (x) => x.state }, { header: 'Level', cell: (x) => <ReviewChip level={x.level} /> },
          { header: 'Enrolled (12 mo)', cell: (x) => (x.enrol_total == null ? '—' : fmtNumber(x.enrol_total)) }, { header: 'Per 1,000 people', cell: (x) => (x.per_1000 == null ? '—' : x.per_1000.toFixed(0)) },
          { header: 'Adults 18+ per 1,000', cell: (x) => (x.adult_per_1000 == null ? '—' : x.adult_per_1000.toFixed(1)) }, { header: 'State saturation', cell: (x) => (x.state_penetration_pct == null ? '—' : `${x.state_penetration_pct.toFixed(0)}%`) },
          { header: 'Signals', cell: (x) => <span className="flex flex-wrap gap-1">{x.flags.map((c) => <span key={c} className="chip bg-slate-100 text-slate-700">{FLAG_LABEL[c] ?? c}</span>)}</span>, className: 'max-w-md' },
          { header: 'Context', cell: (x) => <span className="text-xs text-slate-600">{SAT_LABEL[x.saturation_context] ?? ''}</span>, className: 'max-w-xs' }]} />
      </Panel>
    </Page>
  );
}

export function BiometricPage() {
  const r = useAsync(() => diagnosisApi.biometric(), []); const nat = useNational();
  const [st, setSt] = useState(''); const [view, setView] = useState<'low' | 'high' | 'yoy'>('low');
  const states = useStates(r.data ?? []); if (!r.data || !nat.data) return <Loading />;
  const series = (nat.data.biometric_national ?? []).map((t: any) => ({ m: monthLabel(t.month), '5–17': t.bio_5_17, '17+': t.bio_17p }));
  const ok = r.data.filter((x) => (!st || x.state === st) && x.p517 != null);
  const rows = [...ok].sort((a, b) => (view === 'low' ? (a.p517! - b.p517!) : view === 'high' ? (b.p517! - a.p517!) : ((a.yoy ?? 0) - (b.yoy ?? 0))));
  const incomplete = r.data.filter((x) => x.incomplete).length;
  return (
    <Page title="Biometric Updates" subtitle="Biometric updates by age band (5–17 and 17+), against population, for every district."
      controls={<><StateSelect states={states} value={st} onChange={setSt} /><select aria-label="Sort" className="select" value={view} onChange={(e) => setView(e.target.value as any)}><option value="low">Lowest 5–17 rate first</option><option value="high">Highest 5–17 rate first</option><option value="yoy">Biggest year-on-year fall first</option></select></>}>
      <div className="mb-4 space-y-2">
        <Caveat>The biometric master file holds exactly the same records as the earlier workbook (district-month totals match, apart from a 1–2 unit difference in 5 months). Tamil Nadu and Uttar Pradesh are still cut at Excel's 1,048,575-row limit ({incomplete} districts), so their counts are lower bounds and no rates are shown. Exact duplicate rows are removed.</Caveat>
        <Caveat>The 5–17 band cannot isolate the mandatory child updates at ages 5 and 15, so a low rate points at where to look, not at a proven child-update gap. Rates use the rural + census-town population estimate, so city districts are not shown.</Caveat>
      </div>
      <Panel title="India: biometric updates per month" subtitle="Exact duplicates removed; Tamil Nadu and Uttar Pradesh are incomplete; the last month is partial." className="mb-5">
        <div style={{ height: 260 }} role="img" aria-label="National monthly biometric updates by age band"><ResponsiveContainer width="100%" height="100%"><BarChart data={series} margin={{ top: 6, right: 16, left: 4, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E2EEF9" /><XAxis dataKey="m" tick={{ fontSize: 10 }} /><YAxis tick={{ fontSize: 11 }} tickFormatter={(v: number) => `${(v / 1e6).toFixed(1)}M`} /><Tooltip formatter={(v: any) => fmtNumber(v)} /><Legend />
          <Bar dataKey="5–17" stackId="a" fill="#F28C28" /><Bar dataKey="17+" stackId="a" fill="#0B66C3" /></BarChart></ResponsiveContainer></div>
      </Panel>
      <Panel title={`Districts (${rows.length})`} subtitle="Last 12 complete months. Rates per 1,000 estimated people.">
        <Table<BioRow> rows={rows.slice(0, 400)} rowKey={(x) => x.key} maxHeight={600} columns={[
          { header: 'District', cell: (x) => dlink(x.key, x.district, '#biometric') }, { header: 'State', cell: (x) => x.state }, { header: 'Updates 5–17', cell: (x) => fmtNumber(x.b517 ?? 0) }, { header: 'Updates 17+', cell: (x) => fmtNumber(x.b17p ?? 0) },
          { header: '5–17 per 1,000', cell: (x) => x.p517!.toFixed(0) }, { header: '17+ per 1,000', cell: (x) => x.p17p!.toFixed(0) }, { header: 'Percentile (5–17)', cell: (x) => `${Math.round(x.pct517 ?? 0)}th` },
          { header: 'Share of all updates', cell: (x) => (x.share == null ? '—' : `${(x.share * 100).toFixed(0)}%`) }, { header: 'vs last year', cell: (x) => (x.yoy == null ? '—' : <span className={x.yoy < 0 ? 'font-medium text-red-600' : 'font-medium text-emerald-600'}>{sgn(x.yoy)}</span>) }]} />
      </Panel>
    </Page>
  );
}

export function DemographicPage() {
  const r = useAsync(() => diagnosisApi.demographic(), []); const nat = useNational();
  const [st, setSt] = useState(''); const [view, setView] = useState<'low' | 'high' | 'yoy'>('low');
  const states = useStates(r.data ?? []); if (!r.data || !nat.data) return <Loading />;
  const series = (nat.data.demographic_national ?? []).map((t: any) => ({ m: monthLabel(t.month), '5–17': t.demo_5_17, '17+': t.demo_17p }));
  const ok = r.data.filter((x) => (!st || x.state === st) && x.p17p != null);
  const rows = [...ok].sort((a, b) => (view === 'low' ? (a.p17p! - b.p17p!) : view === 'high' ? (b.p17p! - a.p17p!) : ((a.yoy ?? 0) - (b.yoy ?? 0))));
  const incomplete = r.data.filter((x) => x.incomplete).length;
  return (
    <Page title="Demographic Updates" subtitle="Demographic updates (name, address, date of birth, mobile and similar changes) by age band, against population, for every district."
      controls={<><StateSelect states={states} value={st} onChange={setSt} /><select aria-label="Sort" className="select" value={view} onChange={(e) => setView(e.target.value as any)}><option value="low">Lowest 17+ rate first</option><option value="high">Highest 17+ rate first</option><option value="yoy">Biggest year-on-year fall first</option></select></>}>
      <div className="mb-4 space-y-2">
        <Caveat>The demographic master file holds exactly the same records as the earlier workbook (month totals match). Tamil Nadu and Uttar Pradesh are still cut at Excel's 1,048,575-row limit ({incomplete} districts), so their counts are lower bounds and no rates are shown. Exact duplicate rows are removed.</Caveat>
        <Caveat>A high rate can reflect migration, marriage, document correction or a campaign; it is a place to look, not a quality finding. Rates use the rural + census-town population estimate, so city districts are not shown.</Caveat>
      </div>
      <Panel title="India: demographic updates per month" subtitle="Exact duplicates removed; Tamil Nadu and Uttar Pradesh are incomplete; the last month is partial." className="mb-5">
        <div style={{ height: 260 }} role="img" aria-label="National monthly demographic updates by age band"><ResponsiveContainer width="100%" height="100%"><BarChart data={series} margin={{ top: 6, right: 16, left: 4, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E2EEF9" /><XAxis dataKey="m" tick={{ fontSize: 10 }} /><YAxis tick={{ fontSize: 11 }} tickFormatter={(v: number) => `${(v / 1e6).toFixed(1)}M`} /><Tooltip formatter={(v: any) => fmtNumber(v)} /><Legend />
          <Bar dataKey="5–17" stackId="a" fill="#F28C28" /><Bar dataKey="17+" stackId="a" fill="#0B66C3" /></BarChart></ResponsiveContainer></div>
      </Panel>
      <Panel title={`Districts (${rows.length})`} subtitle="Last 12 complete months. Rates per 1,000 estimated people.">
        <Table<DemoRow> rows={rows.slice(0, 400)} rowKey={(x) => x.key} maxHeight={600} columns={[
          { header: 'District', cell: (x) => dlink(x.key, x.district, '#demographic') }, { header: 'State', cell: (x) => x.state }, { header: 'Updates 5–17', cell: (x) => fmtNumber(x.d517 ?? 0) }, { header: 'Updates 17+', cell: (x) => fmtNumber(x.d17p ?? 0) },
          { header: '5–17 per 1,000', cell: (x) => x.p517!.toFixed(0) }, { header: '17+ per 1,000', cell: (x) => x.p17p!.toFixed(0) }, { header: 'Percentile (17+)', cell: (x) => `${Math.round(x.pct17p ?? 0)}th` },
          { header: 'Share of all updates', cell: (x) => (x.share == null ? '—' : `${(x.share * 100).toFixed(0)}%`) }, { header: 'vs last year', cell: (x) => (x.yoy == null ? '—' : <span className={x.yoy < 0 ? 'font-medium text-red-600' : 'font-medium text-emerald-600'}>{sgn(x.yoy)}</span>) }]} />
      </Panel>
    </Page>
  );
}

export function StatePage() {
  const { name } = useParams(); const r = useIndex();
  const [sort, setSort] = useState<'rank' | 'name' | 'pop'>('rank');
  if (!r.data) return <Loading />;
  const all = r.data.filter((x) => stateSlug(x.state) === name);
  if (!all.length) return <EmptyState title="State not found" hint="No state in the data matches this address. Use the search box to find one." />;
  const st = all[0].state;
  const rows = [...all].sort((a, b) => sort === 'name' ? a.district.localeCompare(b.district) : sort === 'pop' ? (b.population_2025_est ?? 0) - (a.population_2025_est ?? 0) : (a.rank_in_state ?? 9999) - (b.rank_in_state ?? 9999));
  const tiers = ['CRITICAL', 'HIGH', 'MODERATE', 'LOW'].map((t) => [t, all.filter((x) => x.tier === t).length] as const);
  const notRanked = all.filter((x) => x.rank == null).length;
  const popSum = all.reduce((s, x) => s + (x.population_2025_est ?? 0), 0), holders = all.reduce((s, x) => s + (x.holders_formula ?? 0), 0);
  return (
    <>
      <PageHeader title={st} subtitle={`${all.length} districts, ranked for prioritisation by the District Coverage Risk Index (DCRI).`} crumbs={[{ label: 'India', to: '/national' }, { label: 'District diagnosis', to: '/diagnosis' }, { label: st }]}
        controls={<select aria-label="Sort districts" className="select" value={sort} onChange={(e) => setSort(e.target.value as any)}><option value="rank">Highest priority first</option><option value="name">Name A–Z</option><option value="pop">Largest population first</option></select>} />
      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {tiers.map(([t, n]) => <div key={t} className="panel-tight"><p className="text-[11px] text-slate-500">{t[0] + t.slice(1).toLowerCase()} priority</p><p className="text-2xl font-semibold">{n}</p></div>)}
      </div>
      <div className="mb-4 space-y-2">
        <Caveat>Population is the 2025 estimate for rural villages and census towns only, so city districts are under-counted{popSum ? ` (state total of the districts shown: ${fmtNumber(popSum)}; ${fmtNumber(holders)} Aadhaar holders by the population + new enrolments estimate)` : ''}.</Caveat>
        {notRanked > 0 && <Caveat>{notRanked} districts are not ranked because the source data for this state is incomplete.</Caveat>}
      </div>
      <StateMapAndFactors st={st} all={all} />
      <Panel title={`Districts of ${st}`} subtitle="Select a district to open its full page.">
        <Table<IndexRow> rows={rows} rowKey={(x) => x.key} maxHeight={640} columns={[
          { header: 'Rank in state', cell: (x) => x.rank_in_state ?? '—' }, { header: 'District', cell: (x) => dlink(x.key, x.district) }, { header: 'Priority', cell: (x) => <TierBadge tier={x.tier} /> },
          { header: 'DCRI', cell: (x) => x.dcri == null ? 'n/a' : x.dcri.toFixed(1) }, { header: 'Population 2025 (est.)', cell: (x) => x.population_2025_est == null ? '—' : fmtNumber(x.population_2025_est) },
          { header: 'Aadhaar holders (est.)', cell: (x) => x.holders_formula == null ? '—' : fmtNumber(x.holders_formula) }, { header: 'Centres', cell: (x) => x.centres ?? '—' },
          { header: 'PINs to look at', cell: (x) => x.pins_high_priority ?? 0 }, { header: 'New-enrolment review', cell: (x) => <ReviewChip level={x.enrol_review ?? null} /> }]} />
      </Panel>
    </>
  );
}

export function StatesIndexPage() {
  const nav = useNavigate(); const r = useIndex();
  if (!r.data) return <Loading />;
  const m = new Map<string, IndexRow[]>(); r.data.forEach((x) => m.set(x.state, [...(m.get(x.state) ?? []), x]));
  const list = [...m.entries()].map(([st, rows]) => ({ st, n: rows.length, tiers: { CRITICAL: rows.filter((x) => x.tier === 'CRITICAL').length, HIGH: rows.filter((x) => x.tier === 'HIGH').length, MODERATE: rows.filter((x) => x.tier === 'MODERATE').length, LOW: rows.filter((x) => x.tier === 'LOW').length }, crit: rows.filter((x) => x.tier === 'CRITICAL').length, high: rows.filter((x) => x.tier === 'HIGH').length, pop: rows.reduce((a, x) => a + (x.population_2025_est ?? 0), 0) })).sort((a, b) => a.st.localeCompare(b.st));
  return (
    <>
      <PageHeader title="State Intelligence" subtitle="Choose a state to see its map, risk factors and all its districts ranked for prioritisation." crumbs={[{ label: 'India', to: '/national' }, { label: 'District diagnosis', to: '/diagnosis' }, { label: 'States' }]} />
      <Panel title="India: districts by priority" subtitle="Colour = priority tier. Click a dot to open its state." className="mb-5">
        <MapView label="Map of districts in India by priority" height={420} zoom={5} markers={r.data.filter((x) => x.lat != null && x.lon != null).map((x) => ({ id: x.key, lat: x.lat!, lng: x.lon!, title: `${x.district}, ${x.state}`, subtitle: x.tier ? `${x.tier} · score ${x.dcri}` : 'Not ranked', color: x.tier ? TIER_COLOR[x.tier] : '#94A3B8', radius: 4, onClick: () => nav(`/diagnosis/state/${stateSlug(x.state)}`) }))} />
        <div className="mt-3 flex flex-wrap gap-4 text-xs text-slate-600">{(['CRITICAL', 'HIGH', 'MODERATE', 'LOW'] as const).map((t) => <span key={t} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: TIER_COLOR[t] }} />{t}</span>)}<span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-slate-400" />Not ranked</span></div>
      </Panel>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {list.map((x) => (
          <Link key={x.st} to={`/diagnosis/state/${stateSlug(x.st)}`} className="panel-tight block transition hover:-translate-y-0.5 hover:shadow-md">
            <p className="font-semibold text-[#0B2A66]">{x.st}</p>
            <p className="mt-1 text-xs text-slate-500">{x.n} districts · {x.crit} critical · {x.high} high priority</p>
            <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-slate-100" aria-hidden>{(['CRITICAL', 'HIGH', 'MODERATE', 'LOW'] as const).map((t) => <span key={t} style={{ width: `${(100 * x.tiers[t]) / x.n}%`, background: TIER_COLOR[t] }} />)}</div>
          </Link>
        ))}
      </div>
    </>
  );
}

const SCALE: [number, string][] = [[0, '#22A06B'], [40, '#E5B800'], [65, '#F28C28'], [100, '#B91C1C']];
function scaleColor(v: number | null | undefined) {
  if (v == null) return '#94A3B8';
  const x = Math.max(0, Math.min(100, v)); let i = 0; while (i < SCALE.length - 2 && x > SCALE[i + 1][0]) i++;
  const [a0, c0] = SCALE[i], [a1, c1] = SCALE[i + 1]; const t = (x - a0) / (a1 - a0 || 1);
  const h = (c: string) => [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16)); const A = h(c0), B = h(c1);
  return `#${A.map((v, k) => Math.round(v + (B[k] - v) * t).toString(16).padStart(2, '0')).join('')}`;
}
const avg = (rows: IndexRow[], k: string) => { const v = rows.map((r) => r.components?.[k]).filter((x): x is number => typeof x === 'number'); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
const FACTOR_HELP: Record<string, string> = {
  access: 'Active PIN codes with no listed centre, and distance to a centre.',
  structural_activity: 'A high score means fewer updates per 1,000 people than other districts, which points to thin service.',
  instability: 'Months with an unusual drop that the national pattern does not explain.',
  forecast: 'A high score means the forecast points to a fall in updates next month.',
  network: 'Centre network quality: share offering enrolment, centres per PIN.',
  child_mbu: 'A high score means fewer child biometric updates relative to the child population (proxy only).',
};

function StateMapAndFactors({ st, all }: { st: string; all: IndexRow[] }) {
  const nav = useNavigate(); const [factor, setFactor] = useState<string>('dcri');
  const everything = useIndex().data ?? [];
  const keys = ['access', 'structural_activity', 'instability', 'forecast', 'network', 'child_mbu'];
  const mapped = all.filter((r) => r.lat != null && r.lon != null);
  const maxPop = Math.max(1, ...mapped.map((r) => r.population_2025_est ?? 0));
  const val = (r: IndexRow) => (factor === 'dcri' ? r.dcri : r.components?.[factor] ?? null);
  const drivers = Object.fromEntries(keys.map((k) => [k, all.filter((r) => r.drivers?.includes(k)).length]));
  const ranked = all.filter((r) => r.rank != null);
  const flags = [
    ['PINs flagged high priority', all.reduce((a, r) => a + (r.pins_high_priority ?? 0), 0), `of ${fmtNumber(all.reduce((a, r) => a + (r.pins_total ?? 0), 0))} active PINs`],
    ['Districts with a forecast decline risk', all.filter((r) => r.forecast_decline_risk).length, `of ${all.length}`],
    ['Unexplained unusual drops', all.reduce((a, r) => a + (r.anomalies_unexplained ?? 0), 0), 'need a manual check'],
    ['New-enrolment review', all.filter((r) => r.enrol_review === 'REVIEW').length, `${all.filter((r) => r.enrol_review === 'WATCH').length} more on watch`],
    ['Districts with low data confidence', all.filter((r) => r.data_confidence === 'LOW').length, `of ${all.length}`],
  ] as [string, number, string][];
  return (
    <div className="mb-5 grid gap-5 xl:grid-cols-5">
      <Panel title={`Map of ${st}`} subtitle="Each dot is a district at the median school location. Size = estimated population. Colour = the factor chosen below (red is higher priority)." className="xl:col-span-3">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <label className="text-xs text-slate-500" htmlFor="factor">Colour by</label>
          <select id="factor" className="select" value={factor} onChange={(e) => setFactor(e.target.value)}>
            <option value="dcri">Overall priority (DCRI)</option>
            {keys.map((k) => <option key={k} value={k}>{COMPONENT_LABEL[k]}</option>)}
          </select>
        </div>
        <MapView label={`Map of districts in ${st}`} height={430} zoom={8} markers={mapped.map((r) => ({
          id: r.key, lat: r.lat!, lng: r.lon!, title: `${r.district}${r.tier ? ' · ' + r.tier : ' · not ranked'}`,
          subtitle: `${COMPONENT_LABEL[factor] ?? 'Overall priority'}: ${val(r) == null ? 'n/a' : val(r)!.toFixed(0)} / 100`,
          color: scaleColor(val(r)), radius: 7 + 11 * Math.sqrt((r.population_2025_est ?? 0) / maxPop), onClick: () => nav(`/diagnosis/${encodeURIComponent(r.key)}`),
        }))} />
        <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-slate-600">
          <span>Lower</span><span className="h-2.5 w-40 rounded-full" style={{ background: `linear-gradient(to right, ${SCALE.map(([a, c]) => `${c} ${a}%`).join(', ')})` }} /><span>Higher priority</span>
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-slate-400" />not ranked / no data</span>
          <span className="text-slate-500">Click a dot to open the district.</span>
        </div>
        {mapped.length < all.length && <p className="mt-2 text-[11px] text-slate-500">{all.length - mapped.length} districts have no school coordinates and are not drawn. District boundaries are not in the data, so dots stand in for the areas.</p>}
      </Panel>
      <div className="space-y-5 xl:col-span-2">
        <Panel title="Risk factors" subtitle={`Average score of ${ranked.length} ranked districts in ${st} against all India (0–100, higher = more priority).`}>
          {ranked.length === 0 ? <Pending title="No district in this state can be ranked">The update sheet for this state is cut at Excel&apos;s row limit, so the factors cannot be scored fairly.</Pending> : (
            <ul className="space-y-3">
              {keys.map((k) => { const a = avg(all, k), b = avg(everything, k); return (
                <li key={k}>
                  <div className="flex items-baseline justify-between gap-2 text-sm"><span className="font-medium">{COMPONENT_LABEL[k]}</span><span className="text-xs text-slate-500">{a == null ? 'n/a' : a.toFixed(0)} <span className="text-slate-400">· India {b == null ? 'n/a' : b.toFixed(0)}</span></span></div>
                  <div className="relative mt-1 h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full" style={{ width: `${a ?? 0}%`, background: scaleColor(a) }} />{b != null && <span className="absolute -top-0.5 h-3 w-0.5 bg-slate-700" style={{ left: `${b}%` }} title={`India average ${b.toFixed(0)}`} />}</div>
                  <p className="mt-0.5 text-[11px] text-slate-500">{FACTOR_HELP[k]} Main driver in {drivers[k]} {drivers[k] === 1 ? 'district' : 'districts'}.</p>
                </li>); })}
            </ul>
          )}
        </Panel>
        <Panel title="Signals to check" subtitle="Counts across the state's districts.">
          <dl className="grid grid-cols-2 gap-3 text-sm">
            {flags.map(([k, v, h]) => { const na = ranked.length === 0 && !k.startsWith('New-enrolment'); return <div key={k} className="rounded-xl bg-sky-50/60 p-3"><dt className="text-[11px] text-slate-500">{k}</dt><dd className="text-lg font-semibold">{na ? 'not assessed' : fmtNumber(v)}</dd><dd className="text-[11px] text-slate-500">{na ? 'update data incomplete' : h}</dd></div>; })}
          </dl>
        </Panel>
      </div>
    </div>
  );
}

export function MigrationPage() {
  const r = useAsync(() => diagnosisApi.migration(), []);
  const [st, setSt] = useState(''); const [view, setView] = useState<'recent' | 'other' | 'born'>('recent');
  const states = useStates(r.data ?? []); if (!r.data) return <Loading />;
  const rows = r.data.filter((x) => !st || x.state === st).sort((a, b) => view === 'recent' ? (b.recent_per_1000 ?? 0) - (a.recent_per_1000 ?? 0) : view === 'other' ? (b.other_state_born ?? 0) - (a.other_state_born ?? 0) : (b.not_born_here ?? 0) - (a.not_born_here ?? 0));
  const pc = (v: number | null) => (v == null ? '—' : `${(v * 100).toFixed(0)}%`);
  return (
    <Page title="Migration (Census 2011)" subtitle="How mobile each district's population was in 2011: where people were born and who had moved in during the previous 9 years."
      controls={<><StateSelect states={states} value={st} onChange={setSt} /><select aria-label="Sort" className="select" value={view} onChange={(e) => setView(e.target.value as any)}><option value="recent">Most recent movers per 1,000 first</option><option value="other">Highest share born in another state first</option><option value="born">Highest share born elsewhere first</option></select></>}>
      <div className="mb-4 space-y-2">
        <Caveat>Source: Census of India 2011, tables D-01 (place of birth) and D-02 (last residence and duration), all states. These describe 2011, not today, and they do not show why anyone moved or any recent change in a district.</Caveat>
        <Caveat>Districts formed after 2011 are shown with the figures of the older, larger district they came from (marked “older district”). {r.data.length} of 781 districts have figures; the rest cannot be matched to a 2011 district with enough certainty and show nothing rather than a guess.</Caveat>
      </div>
      <Panel title={`Districts (${rows.length})`} subtitle="Recent movers = people who had arrived within 9 years before the 2011 census, per 1,000 residents.">
        <Table<MigRow> rows={rows.slice(0, 500)} rowKey={(x) => x.key} maxHeight={640} columns={[
          { header: 'District', cell: (x) => dlink(x.key, x.district, '#migration') }, { header: 'State', cell: (x) => x.state }, { header: 'Population 2011', cell: (x) => (x.pop == null ? '—' : fmtNumber(x.pop)) },
          { header: 'Born elsewhere', cell: (x) => pc(x.not_born_here) }, { header: 'Born in another state', cell: (x) => pc(x.other_state_born) }, { header: 'Recent movers per 1,000', cell: (x) => (x.recent_per_1000 == null ? '—' : x.recent_per_1000.toFixed(0)) },
          { header: 'Of recent movers, from other states', cell: (x) => pc(x.recent_other_state) }, { header: 'Main origin state', cell: (x) => x.top_origin ?? '—' }, { header: 'Applies to', cell: (x) => (x.reliability === 'DIRECT' ? 'this district' : 'older district') }]} />
      </Panel>
    </Page>
  );
}

export const BAND_LABEL: Record<string, string> = { MOST_BACKWARD_FIFTH: 'Most backward fifth', BACKWARD: 'Backward', MIDDLE: 'Middle', BETTER_OFF: 'Better off' };
export const BAND_COLOR: Record<string, string> = { MOST_BACKWARD_FIFTH: 'bg-rose-100 text-rose-800', BACKWARD: 'bg-amber-100 text-amber-800', MIDDLE: 'bg-slate-100 text-slate-700', BETTER_OFF: 'bg-emerald-100 text-emerald-800' };
const IND_LABEL: Record<string, string> = { illiteracy: 'No education', landless: 'Landless', manual_labour_income: 'Manual labour income', kutcha_walls: 'Kutcha walls', no_salaried_member: 'No salaried member', low_income: 'Low income' };

export function BackwardPage() {
  const r = useAsync(() => diagnosisApi.socioeconomic(), []);
  const [st, setSt] = useState(''); const [band, setBand] = useState(''); const [asp, setAsp] = useState(false);
  const states = useStates(r.data ?? []); if (!r.data) return <Loading />;
  const rows = r.data.filter((x) => (!st || x.state === st) && (!band || x.band === band) && (!asp || x.aspirational)).sort((a, b) => (b.index ?? -1) - (a.index ?? -1));
  const scored = r.data.filter((x) => x.index != null), top = scored.filter((x) => x.band === 'MOST_BACKWARD_FIFTH').length, aspAll = r.data.filter((x) => x.aspirational);
  return (
    <Page title="Backward districts (socio-economic)" subtitle="Rural household deprivation from the 2011-12 Socio-Economic and Caste Census, with NITI Aayog's Aspirational Districts flagged."
      controls={<><StateSelect states={states} value={st} onChange={setSt} />
        <select aria-label="Band" className="select" value={band} onChange={(e) => setBand(e.target.value)}><option value="">All bands</option>{Object.entries(BAND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={asp} onChange={(e) => setAsp(e.target.checked)} /> Aspirational only</label></>}>
      <div className="mb-4 space-y-2">
        <Caveat>The index is this project's own composite, not an official classification. It averages each district's national percentile on six rural indicators (no education, landless, manual labour as main income, non-solid walls, no salaried member, low earner) and needs at least four of them. It describes rural households in 2011-12 and is not part of the DCRI.</Caveat>
        <Caveat>{scored.length} districts have an index. Mostly urban districts, districts whose villages come from several 2011 districts, and districts without data are not scored. The Aspirational flag is a separate official programme list (112 districts, 2018), taken from NITI Aayog as reproduced on Wikipedia. Data is at district and sub-district level; village-level backwardness needs SECC village data, which is not loaded. SECC data is licensed CC BY-NC-SA 4.0 (non-commercial).</Caveat>
      </div>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        {[['Districts scored', scored.length], ['Most backward fifth', top], ['Aspirational districts in the top two bands', aspAll.filter((x) => x.band === 'MOST_BACKWARD_FIFTH' || x.band === 'BACKWARD').length + ' of ' + aspAll.length]].map(([k, v]) => <div key={String(k)} className="panel"><div className="text-xs text-slate-500">{k}</div><div className="text-2xl font-semibold">{v}</div></div>)}
      </div>
      <Panel title={`Districts (${rows.length})`} subtitle="Higher index = more deprived. Click a district for its sub-districts (blocks / mandals).">
        <Table<SocioRow> rows={rows.slice(0, 800)} rowKey={(x) => x.key} maxHeight={640} columns={[
          { header: 'District', cell: (x) => dlink(x.key, x.district, '#socioeconomic') }, { header: 'State', cell: (x) => x.state },
          { header: 'Index (0-100)', cell: (x) => (x.index == null ? 'not scored' : x.index.toFixed(1)) },
          { header: 'Band', cell: (x) => (x.band ? <span className={`chip ${BAND_COLOR[x.band]}`}>{BAND_LABEL[x.band]}</span> : '—') },
          { header: 'Aspirational (NITI)', cell: (x) => (x.aspirational ? <span className="chip bg-violet-100 text-violet-800">Yes</span> : '—') },
          { header: 'Most deprived on', cell: (x) => (x.weakest ? IND_LABEL[x.weakest] : '—') }, { header: 'Applies to', cell: (x) => (x.reliability == null ? '—' : x.reliability === 'DIRECT' ? 'this district' : 'older district') }]} />
      </Panel>
    </Page>
  );
}

export function SchemesPage() {
  const r = useAsync(() => diagnosisApi.schemes(), []); const rd = useAsync(() => diagnosisApi.schemesDistrict(), []);
  const [key, setKey] = useState('health_insurance'); const [view, setView] = useState<'district' | 'state'>('district'); const [st, setSt] = useState('');
  const states = useStates(rd.data ?? []); if (!r.data || !rd.data) return <Loading />;
  const india = r.data.find((x) => x.state === 'India'), labels = india?.measures ?? [];
  const f = (v: number | null | undefined) => (v == null ? '—' : `${Number(v).toFixed(1)}%`); const ind = india?.measures.find((m) => m.key === key);
  const srows = r.data.filter((x) => x.state !== 'India').map((x) => ({ state: x.state, m: x.measures.find((m) => m.key === key) })).filter((x) => x.m).sort((a, b) => (a.m!.nfhs5 ?? -1) - (b.m!.nfhs5 ?? -1));
  const drows = rd.data.filter((x) => !st || x.state === st).filter((x) => x[key] != null).sort((a, b) => Number(a[key]) - Number(b[key]));
  return (
    <Page title="Schemes and services" subtitle="Household coverage that depends on government schemes and Aadhaar-linked services, from the National Family Health Survey (district and state)."
      controls={<><select aria-label="View" className="select" value={view} onChange={(e) => setView(e.target.value as any)}><option value="district">District-wise</option><option value="state">State-wise</option></select>
        {view === 'district' && <StateSelect states={states} value={st} onChange={setSt} />}
        <select aria-label="Measure" className="select" value={key} onChange={(e) => setKey(e.target.value)}>{labels.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}</select></>}>
      <div className="mb-4 space-y-2">
        <Caveat>Source: NFHS-5 (2019-21) and NFHS-4 (2015-16). State figures are published by MoSPI; district figures are the IIPS district fact sheets as digitised on GitHub (secondary source), matched to our districts by name. {rd.data.length} of 781 districts matched; new or re-drawn districts are left without numbers. These are survey estimates of household coverage, not scheme beneficiary counts and not Aadhaar seeding.</Caveat>
        <Caveat>Pincode-wise scheme data does not exist in any source loaded here, so none is shown. MGNREGA, PM-KISAN, PMAY, PDS and DBT beneficiary data are also not loaded.</Caveat>
      </div>
      {view === 'district' ? (
        <Panel title={`Districts (${drows.length}). India: ${f(ind?.nfhs5)}`} subtitle={`${ind?.label ?? ''}. Lowest NFHS-5 value first.`}>
          <Table<SchemeDistRow> rows={drows.slice(0, 800)} rowKey={(x) => x.key} maxHeight={640} columns={[
            { header: 'District', cell: (x) => dlink(x.key, x.district, '#schemes') }, { header: 'State', cell: (x) => x.state },
            { header: 'NFHS-5 (2019-21)', cell: (x) => f(x[key] as number) }, { header: 'NFHS-4 (2015-16)', cell: (x) => f(x[key + '_4'] as number) },
            { header: 'Change (points)', cell: (x) => (x[key] == null || x[key + '_4'] == null ? '—' : `${Number(x[key]) - Number(x[key + '_4']) > 0 ? '+' : ''}${(Number(x[key]) - Number(x[key + '_4'])).toFixed(1)}`) }]} />
        </Panel>
      ) : (
        <Panel title={ind ? `${ind.label}. India: ${f(ind.nfhs5)} (NFHS-5), ${f(ind.nfhs4)} (NFHS-4)` : 'States'} subtitle="Lowest NFHS-5 value first.">
          <Table<{ state: string; m: SchemeRow['measures'][number] | undefined }> rows={srows} rowKey={(x) => x.state} maxHeight={640} columns={[
            { header: 'State', cell: (x) => <Link className="font-medium text-brand underline" to={`/diagnosis/state/${stateSlug(x.state)}`}>{x.state}</Link> },
            { header: 'NFHS-5 (2019-21)', cell: (x) => f(x.m?.nfhs5) }, { header: 'NFHS-4 (2015-16)', cell: (x) => f(x.m?.nfhs4) },
            { header: 'Change (points)', cell: (x) => (x.m?.change == null ? '—' : `${x.m.change > 0 ? '+' : ''}${x.m.change.toFixed(1)}`) }]} />
        </Panel>
      )}
    </Page>
  );
}
