import { useIndex, useNational } from '@/hooks/useDiagnosis';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, Gauge, MapPinned, SearchX, TrendingDown } from 'lucide-react';
import PageHeader from '@/components/ui/PageHeader';
import KpiRow from '@/components/ui/KpiRow';
import StatCard from '@/components/ui/StatCard';
import Panel from '@/components/ui/Panel';
import Table from '@/components/ui/Table';
import Loading, { EmptyState } from '@/components/ui/Loading';
import MapView from '@/components/map/MapView';
import { Caveat, ConfidenceDot, monthLabel, TIER_COLOR, TierBadge, ACTION_LABEL, COMPONENT_LABEL } from '@/components/diagnosis/bits';
import { fmtNumber } from '@/utils/format';
import type { IndexRow } from '@/types/diagnosis';

const TIERS = ['CRITICAL', 'HIGH', 'MODERATE', 'LOW'] as const;

export default function DiagnosisOverview() {
  const navigate = useNavigate();
  const idx = useIndex();
  const nat = useNational();
  const [state, setState] = useState('');
  const [tier, setTier] = useState('');
  const [q, setQ] = useState('');
  const rows = idx.data ?? [];
  const states = useMemo(() => [...new Set(rows.map((r) => r.state))].sort(), [rows]);
  const filtered = useMemo(
    () => rows.filter((r) => (!state || r.state === state) && (!tier || (tier === 'NOT_RANKED' ? !r.tier : r.tier === tier)) && (!q || r.district.toLowerCase().includes(q.toLowerCase()))),
    [rows, state, tier, q],
  );
  if (idx.error) return <div role="alert" className="panel text-sm text-red-700">{idx.error}</div>;
  if (idx.loading || !idx.data || !nat.data) return <Loading label="Loading district diagnosis" />;
  const n = nat.data;
  const notRanked = rows.filter((r) => !r.tier).length;
  const unexplained = rows.reduce((s, r) => s + r.anomalies_unexplained, 0);
  const declining = rows.filter((r) => r.forecast_decline_risk).length;
  const mapped = filtered.filter((r) => r.lat != null && r.lon != null);

  return (
    <>
      <PageHeader
        title="District diagnosis"
        subtitle="Which districts to look at first, and what the evidence says about why."
        crumbs={[{ label: 'India', to: '/national' }, { label: 'District diagnosis' }]}
        controls={
          <>
            <select aria-label="Filter by state" className="rounded-xl border border-sky-100 bg-white px-3 py-2 text-sm" value={state} onChange={(e) => setState(e.target.value)}>
              <option value="">All states</option>
              {states.map((s) => <option key={s}>{s}</option>)}
            </select>
            <select aria-label="Filter by priority" className="rounded-xl border border-sky-100 bg-white px-3 py-2 text-sm" value={tier} onChange={(e) => setTier(e.target.value)}>
              <option value="">All priorities</option>
              {TIERS.map((t) => <option key={t}>{t}</option>)}
              <option value="NOT_RANKED">Not ranked</option>
            </select>
            <input aria-label="Search district" placeholder="Search district" className="rounded-xl border border-sky-100 bg-white px-3 py-2 text-sm" value={q} onChange={(e) => setQ(e.target.value)} />
          </>
        }
      />
      <KpiRow>
        <StatCard icon={MapPinned} label="Districts analysed" value={fmtNumber(n.districts)} hint={`${fmtNumber(n.ranked)} ranked`} />
        <StatCard icon={AlertTriangle} tone="red" label="Critical + high priority" value={fmtNumber((n.tiers.CRITICAL ?? 0) + (n.tiers.HIGH ?? 0))} hint="to review first" />
        <StatCard icon={SearchX} tone="orange" label="Unexplained drops" value={fmtNumber(unexplained)} hint="need a human look" />
        <StatCard icon={TrendingDown} tone="orange" label="Forecast decline risk" value={fmtNumber(declining)} hint="districts" />
        <StatCard icon={Gauge} tone="green" label="Not ranked" value={fmtNumber(notRanked)} hint="incomplete data, shown honestly" />
      </KpiRow>
      <div className="mb-6"><Caveat>
        The score (DCRI) is a prioritisation aid built from six evidence components. It is not a measure of Aadhaar coverage — no Aadhaar-holder counts below state level exist in the supplied data.
        Tamil Nadu and Uttar Pradesh update sheets stop at Excel&apos;s row limit, so those districts are not ranked. Enrolment now covers all states (UIDAI master, duplicates removed). Final decisions stay with people.
      </Caveat></div>

      <div className="mb-6 grid gap-6 xl:grid-cols-5">
        <Panel title="Where the priority districts are" subtitle="Dots sit at the median school location of each district. Colour = priority tier." className="xl:col-span-3">
          <MapView label="Map of districts by priority" height={460} markers={mapped.map((r) => ({
            id: r.key, lat: r.lat!, lng: r.lon!, title: `${r.district}, ${r.state}`, subtitle: r.tier ? `${r.tier} · score ${r.dcri}` : 'Not ranked',
            color: r.tier ? TIER_COLOR[r.tier] : '#94A3B8', radius: 5, onClick: () => navigate(`/diagnosis/${encodeURIComponent(r.key)}`),
          }))} />
          <div className="mt-3 flex flex-wrap gap-4 text-xs text-slate-600">
            {TIERS.map((t) => <span key={t} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: TIER_COLOR[t] }} />{t} ({n.tiers[t] ?? 0})</span>)}
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-slate-400" />Not ranked</span>
          </div>
        </Panel>
        <Panel title="How the score is built" subtitle="Weights are fixed and editable in pipeline/config.py." className="xl:col-span-2">
          <ul className="space-y-2 text-sm">
            {Object.entries(n.weights).map(([k, w]) => (
              <li key={k} className="flex items-center justify-between gap-3">
                <span>{COMPONENT_LABEL[k] ?? k}</span>
                <span className="flex items-center gap-2"><span className="h-2 rounded bg-brand" style={{ width: `${(w as number) * 300}px` }} /><span className="w-10 text-right text-xs text-slate-500">{Math.round((w as number) * 100)}%</span></span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-slate-500">Each component is a percentile rank among districts. Missing components are left out and the rest re-weighted; at least three are needed to rank a district.</p>
          <Link to="/diagnosis/about" className="mt-3 inline-block text-sm font-medium text-brand underline">Method, data status and limits</Link>
        </Panel>
      </div>

      <Panel title="India: monthly activity" subtitle="All districts together. Updates exclude exact duplicate rows; Tamil Nadu and Uttar Pradesh updates are cut at Excel's row limit. The last month is partial." className="mb-6">
        <div style={{ height: 260 }} role="img" aria-label="National monthly updates and enrolments"><ResponsiveContainer width="100%" height="100%">
          <LineChart data={(n.trend?.series ?? []).map((t: any) => ({ m: monthLabel(t.month), Updates: t.total_updates, Enrolments: (() => { const e = (n.enrolment_national ?? []).find((q: any) => q.month === t.month); return e ? e.enrol_0_5 + e.enrol_5_17 + e.enrol_18p : null; })() }))} margin={{ top: 6, right: 16, left: 4, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#E2EEF9" /><XAxis dataKey="m" tick={{ fontSize: 11 }} /><YAxis tick={{ fontSize: 11 }} tickFormatter={(v: number) => `${(v / 1e6).toFixed(0)}M`} /><Tooltip formatter={(v: any) => fmtNumber(v)} /><Legend />
            <Line dataKey="Updates" stroke="#0B66C3" strokeWidth={2.2} dot={false} /><Line dataKey="Enrolments" stroke="#22A06B" strokeWidth={2.2} dot={false} />
          </LineChart></ResponsiveContainer></div>
      </Panel>

      <Panel title={`Districts (${fmtNumber(filtered.length)})`} subtitle="Sorted by priority rank. Select a district for its full diagnosis.">
        {filtered.length === 0 ? <EmptyState title="No district matches these filters" /> : (
          <Table<IndexRow>
            rows={filtered.slice(0, 300)}
            rowKey={(r) => r.key}
            maxHeight={560}
            columns={[
              { header: 'Rank', cell: (r) => r.rank ?? '—' },
              { header: 'District', cell: (r) => <Link className="font-medium text-brand underline" to={`/diagnosis/${encodeURIComponent(r.key)}`}>{r.district}</Link> },
              { header: 'State', cell: (r) => r.state },
              { header: 'Score', cell: (r) => (r.dcri == null ? '—' : r.dcri.toFixed(1)) },
              { header: 'Priority', cell: (r) => <TierBadge tier={r.tier} /> },
              { header: 'Main drivers', cell: (r) => (r.drivers.length ? r.drivers.map((d) => COMPONENT_LABEL[d] ?? d).join(', ') : '—'), className: 'max-w-[18rem]' },
              { header: 'Evidence', cell: (r) => <ConfidenceDot level={r.data_confidence} /> },
              { header: 'Suggested first step', cell: (r) => ACTION_LABEL(r.top_action) },
            ]}
          />
        )}
        {filtered.length > 300 && <p className="mt-2 text-xs text-slate-500">Showing the first 300 of {fmtNumber(filtered.length)}. Use the filters to narrow.</p>}
      </Panel>
    </>
  );
}
