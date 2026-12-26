import { Area, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import Panel from '@/components/ui/Panel';
import Table from '@/components/ui/Table';
import { COMPONENT_LABEL, ConfidenceDot, TierBadge } from '@/components/diagnosis/bits';
import { fmtNumber } from '@/utils/format';
import type { Dossier } from '@/types/diagnosis';
import { coverageText, pinCoverage } from '@/utils/pinCoverage';

const VERDICT_TONE: Record<string, string> = { SUPPORTED: 'bg-emerald-50 text-emerald-700', PLAUSIBLE: 'bg-yellow-50 text-yellow-800', WEAK: 'bg-slate-100 text-slate-600', INSUFFICIENT_EVIDENCE: 'bg-slate-100 text-slate-500' };
const verdictText = (v: string) => v.replace(/_/g, ' ').toLowerCase();
const sp = (v: number | null | undefined, d = 0) => (v == null || !isFinite(v) ? 'n/a' : `${v > 0 ? '+' : ''}${v.toFixed(d)}%`);
const num = (v: unknown, d = 0) => (typeof v === 'number' ? fmtNumber(v, d) : 'not available');

/** The full evidence sections of a district dossier (score build-up, forecast, drop investigation, infrastructure, child proxy, next steps). */
export default function DetailedSections({ x }: { x: Dossier }) {
  const tl = x.timeline.map((t) => ({ month: t.month, Biometric: t.bio, Demographic: t.demo, district: t.district_index, national: t.national_index, partial: t.partial }));
  const fc = (x.forecast?.forecast ?? []) as { month: string; forecast: number; lo80: number; hi80: number; change_vs_trailing_3m_pct: number }[];
  const investigated = (x.anomalies as any[]).filter((a) => a.investigated);
  const surges = (x.anomalies as any[]).filter((a) => a.kind === 'SURGE');
  const comps = Object.entries(x.dcri.components as Record<string, number | null>);
  return (
    <>
      <div className="mb-6 grid gap-6 xl:grid-cols-5">
        <Panel title="Monthly update activity" subtitle="Biometric and demographic updates per month. The last month is partial." className="xl:col-span-3">
          <div style={{ height: 300 }} role="img" aria-label="Monthly biometric and demographic updates">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={tl} margin={{ top: 4, right: 16, left: 4, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2EEF9" />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} />
                <Tooltip formatter={(v: number) => fmtNumber(v)} />
                <Legend />
                <Area type="monotone" dataKey="Demographic" stackId="1" stroke="#F28C28" fill="#F28C28" fillOpacity={0.35} connectNulls={false} />
                <Area type="monotone" dataKey="Biometric" stackId="1" stroke="#0B66C3" fill="#0B66C3" fillOpacity={0.35} connectNulls={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Panel>
        <Panel title="This district against India" subtitle="Both lines are indexed to their own 2025 monthly average (=100)." className="xl:col-span-2">
          <div style={{ height: 300 }} role="img" aria-label="District index against national index">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={tl} margin={{ top: 4, right: 16, left: 4, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2EEF9" />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend />
                <Line type="monotone" dataKey="district" name="This district" stroke="#0B66C3" strokeWidth={2} dot={false} connectNulls={false} />
                <Line type="monotone" dataKey="national" name="India" stroke="#94A3B8" strokeWidth={2} strokeDasharray="5 4" dot={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      </div>

      <div className="mb-6 grid gap-6 xl:grid-cols-2">
        <Panel title="Why this score" subtitle={`${x.dcri.components_available} of 6 evidence components available`}>
          <ul className="space-y-2.5">
            {comps.map(([k, v]) => (
              <li key={k} className="text-sm">
                <div className="flex justify-between"><span>{COMPONENT_LABEL[k] ?? k}</span><span className="text-slate-500">{v == null ? 'no data' : `${v.toFixed(0)} / 100`}</span></div>
                <div className="mt-1 h-2 rounded bg-sky-50"><div className="h-2 rounded bg-brand" style={{ width: v == null ? 0 : `${v}%` }} /></div>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex items-center gap-3 text-xs text-slate-600"><TierBadge tier={x.dcri.tier} /> Evidence confidence: <ConfidenceDot level={x.dcri.data_confidence} /></div>
          <p className="mt-2 text-xs text-slate-500">{x.dcri.reading}</p>
        </Panel>
        <Panel title="Forecast, next three months" subtitle={x.forecast?.available ? `Method: ${x.forecast.method}. Range shows an 80% interval from past forecast errors.` : 'No reliable forecast for this district'}>
          {x.forecast?.available ? (
            <Table rows={fc} rowKey={(r) => r.month} columns={[
              { header: 'Month', cell: (r) => r.month },
              { header: 'Expected updates', cell: (r) => fmtNumber(r.forecast) },
              { header: '80% range', cell: (r) => `${fmtNumber(r.lo80)} – ${fmtNumber(r.hi80)}` },
              { header: 'vs last 3 months', cell: (r) => sp(r.change_vs_trailing_3m_pct) },
            ]} />
          ) : <p className="text-sm text-slate-600">{x.forecast?.reason ?? 'Not enough history, or the model did not beat a simple baseline.'}</p>}
        </Panel>
      </div>

      <Panel title="Unusual drops and what the evidence says" subtitle="A drop is investigated only if it is at least 25% below the recent average, statistically unusual, and not just the national pattern." className="mb-6">
        {investigated.length === 0 ? <p className="text-sm text-slate-600">No district-specific unusual drop in the last 12 complete months.</p> : (
          <div className="space-y-5">
            {investigated.map((a) => (
              <article key={a.month} className="rounded-xl border border-sky-100 p-4">
                <header className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold">{a.month}: {fmtNumber(a.value)} updates, {sp(a.change_pct)} vs recent average <span className="text-xs font-normal text-slate-500">(India {sp(a.national_change_pct)})</span></h3>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${a.outcome === 'EXPLAINED_BY_EVIDENCE' ? 'bg-emerald-50 text-emerald-700' : 'bg-orange-50 text-orange-700'}`}>
                    {a.outcome === 'EXPLAINED_BY_EVIDENCE' ? `Best-supported: ${a.best_explanation?.name}` : 'Unexplained — manual review'}
                  </span>
                </header>
                <ul className="mt-3 grid gap-2 md:grid-cols-2">
                  {(a.hypotheses as any[]).map((hy) => (
                    <li key={hy.id} className="rounded-lg bg-slate-50 p-3 text-sm">
                      <div className="flex justify-between gap-2"><span className="font-medium">{hy.name}</span><span className={`h-fit rounded-full px-2 py-0.5 text-xs ${VERDICT_TONE[hy.verdict] ?? ''}`}>{verdictText(hy.verdict)}</span></div>
                      <p className="mt-1 text-xs text-slate-500">Confidence {Math.round(hy.confidence * 100)}% · evidence available {Math.round(hy.evidence_completeness * 100)}%</p>
                      <ul className="mt-2 space-y-1 text-xs text-slate-600">
                        {(hy.items as any[]).map((it) => <li key={it.label}>{it.available ? '•' : '○'} {it.label}: <span className="text-slate-500">{it.detail}</span></li>)}
                      </ul>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        )}
        {surges.length > 0 && <p className="mt-3 text-xs text-slate-500">Also noted: {surges.length} unusual rise(s) — {surges.map((s) => s.month).join(', ')}.</p>}
      </Panel>

      <div className="mb-6 grid gap-6 xl:grid-cols-2">
        <Panel title="Centres, network and schools">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <dt className="text-slate-500">PINs with a listed centre</dt><dd>{coverageText(pinCoverage(x))}</dd>
            <dt className="text-slate-500">Download speed (median)</dt><dd>{x.infrastructure.metrics.network_download_mbps == null ? 'not available' : `${num(x.infrastructure.metrics.network_download_mbps, 0)} Mbps`}</dd>
            <dt className="text-slate-500">Share of tiles below 10 Mbps</dt><dd>{x.infrastructure.metrics.network_share_tiles_below_10mbps == null ? 'not available' : `${(x.infrastructure.metrics.network_share_tiles_below_10mbps * 100).toFixed(0)}%`}</dd>
            <dt className="text-slate-500">Large schools far from a centre</dt><dd>{num(x.infrastructure.metrics.large_schools_far_from_centre)} of {num(x.infrastructure.metrics.large_schools)}</dd>
          </dl>
          <p className="mt-3 text-xs text-slate-500">{x.infrastructure.centre_data_note} Network figures are Ookla Q4 2024 speed tests; fixed versus mobile is not stated in the file.</p>
        </Panel>
        <Panel title="Child biometric updates (proxy)" subtitle="Update bands are 5–17 and 17+, so ages 5 and 15 cannot be separated.">
          <dl className="mb-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <dt className="text-slate-500">5–17 biometric updates, 2025</dt><dd>{num(x.child_mbu.bio_updates_5_17_2025)}</dd>
            <dt className="text-slate-500">Per 1,000 estimated people</dt><dd>{num(x.child_mbu.proxy_bio_updates_5_17_per_1000_pop_2025, 1)}</dd>
          </dl>
          {(x.child_mbu.camp_candidates as any[]).length > 0 && (
            <Table rows={x.child_mbu.camp_candidates as any[]} rowKey={(r: any) => `${r.school}${r.pin}`} columns={[
              { header: 'Large school far from a centre', cell: (r: any) => r.school },
              { header: 'PIN', cell: (r: any) => r.pin },
              { header: 'Students', cell: (r: any) => fmtNumber(r.students) },
              { header: 'km to centre', cell: (r: any) => (r.km_to_nearest_centre == null ? 'n/a' : Number(r.km_to_nearest_centre).toFixed(1)) },
            ]} />
          )}
          <p className="mt-3 text-xs text-slate-500">{x.child_mbu.limits}</p>
        </Panel>
      </div>

      <Panel title="Suggested next steps" subtitle="Hypotheses to check on the ground, ordered by priority. None is a decision." className="mb-6">
        <ol className="space-y-4">
          {(x.recommendations as any[]).map((r) => (
            <li key={r.id} className="rounded-xl border border-sky-100 p-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{r.title}</h3><span className="rounded-full bg-sky-50 px-2 py-0.5 text-xs text-brand">evidence: {String(r.evidence_strength).toLowerCase()}</span></div>
              <p className="mt-1">{r.recommended_action}</p>
              <p className="mt-1 text-slate-500">{r.why_it_may_help}</p>
              <ul className="mt-2 list-disc pl-5 text-xs text-slate-600">{(r.evidence as string[]).map((e) => <li key={e}>{e}</li>)}</ul>
              <p className="mt-2 text-xs text-slate-500"><strong>Still unknown:</strong> {(r.missing_information as string[]).join('; ')}</p>
              <p className="mt-1 text-xs font-medium text-amber-800">Decision: a human officer must confirm before any action.</p>
            </li>
          ))}
          {(x.recommendations as any[]).length === 0 && <li className="text-sm text-slate-600">No action is suggested from the evidence available.</li>}
        </ol>
      </Panel>
    </>
  );
}
