import { useNational } from '@/hooks/useDiagnosis';
import PageHeader from '@/components/ui/PageHeader';
import Panel from '@/components/ui/Panel';
import Table from '@/components/ui/Table';
import Loading from '@/components/ui/Loading';
import { Caveat, COMPONENT_LABEL } from '@/components/diagnosis/bits';

const AGENTS = [
  ['Data', 'Loads each source, records rows read, duplicates and gaps.'],
  ['Data quality', 'Flags truncated, duplicated or incomplete months so they are not mistaken for real change.'],
  ['Pattern', 'Compares each district with similar districts and the state.'],
  ['Trend', 'Year-on-year and recent slope against the national movement.'],
  ['Anomaly', 'Finds drops of 25% or more that are statistically unusual and not just the national pattern.'],
  ['Migration', 'Places the state by Census 2011 migration; district-level migration is not in the data.'],
  ['Infrastructure', 'Centres per active PIN, network tests, large schools far from a centre.'],
  ['Child biometric', 'Proxy only, from the 5–17 update band; lists school camp candidates.'],
  ['Prediction', 'Three-month forecast, used only when it beats a naive baseline in back-testing.'],
  ['Evidence', 'Scores each possible explanation and says which are supported, plausible, weak, or lack evidence.'],
  ['Policy', 'Turns the evidence into hypotheses for a person to check. Never a decision.'],
];

export default function DiagnosisAbout() {
  const nat = useNational();
  if (nat.loading || !nat.data) return <Loading />;
  const n = nat.data;
  return (
    <>
      <PageHeader title="Method, data status and limits" crumbs={[{ label: 'India', to: '/national' }, { label: 'District diagnosis', to: '/diagnosis' }, { label: 'Method' }]}
        subtitle={`Pipeline version ${n.version}, built ${n.built_utc}`} />
      <div className="mb-6 space-y-2">
        <Caveat>Not in the supplied data: Aadhaar-holder counts below state level, weather, SDG indicators, RBI/banking, scheme enrolment, authentication and e-KYC. Hypotheses that need them are shown as “insufficient evidence”, not guessed.</Caveat>
        <Caveat>{n.truncated_states.join(' and ')} sheets stop at Excel&apos;s 1,048,575-row limit, so those districts are not ranked. Enrolment records cover Karnataka, Kerala, Ladakh and Lakshadweep only. Population values for 2025 are estimates.</Caveat>
      </div>
      <div className="mb-6 grid gap-6 xl:grid-cols-2">
        <Panel title="The eleven analysis steps"><Table rows={AGENTS.map(([a, b]) => ({ a, b }))} rowKey={(r) => r.a} columns={[{ header: 'Step', cell: (r) => <strong>{r.a}</strong> }, { header: 'What it does', cell: (r) => r.b }]} /></Panel>
        <Panel title="Priority score weights" subtitle="Set in pipeline/config.py"><Table rows={Object.entries(n.weights)} rowKey={(r) => r[0]} columns={[{ header: 'Component', cell: (r) => COMPONENT_LABEL[r[0]] ?? r[0] }, { header: 'Weight', cell: (r) => `${Math.round((r[1] as number) * 100)}%` }]} />
          <p className="mt-3 text-xs text-slate-500">Anomaly rule: {JSON.stringify(n.anomaly_rule)}</p></Panel>
      </div>
      <Panel title="Data sources" subtitle="What each source contributed to this build. Pending sources are not guessed.">
        <Table rows={((n.ingestion?.sources ?? []) as any[])} rowKey={(r) => r.id} columns={[
          { header: 'Source', cell: (r) => <strong>{r.name}</strong> },
          { header: 'Status', cell: (r) => <span className={`chip ${r.status === 'IN_USE' ? 'bg-emerald-50 text-emerald-700' : r.status === 'PARTIAL' ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-500'}`}>{String(r.status).replace('_', ' ').toLowerCase()}</span> },
          { header: 'Rows read', cell: (r) => (r.rows_in ? Number(r.rows_in).toLocaleString('en-IN') : '—') },
          { header: 'Note', cell: (r) => <span className="text-xs text-slate-600">{r.note}</span>, className: 'max-w-xl' }]} />
      </Panel>
    </>
  );
}
