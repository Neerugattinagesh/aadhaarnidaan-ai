import { useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, Cog, Database, Eye, Lightbulb, ShieldCheck, Wrench } from 'lucide-react';
import { Link } from 'react-router-dom';
import { buildDistrictActions, type DistrictAction } from '@/services/districtActions';
import { buildEvidence, type EvGroup } from '@/services/districtEvidence';
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fmtNumber } from '@/utils/format';
import { monthLabel } from './bits';
import type { Dossier } from '@/types/diagnosis';

const TABS = ['Summary', 'Evidence', 'Forecast', 'Actions'] as const;
const VERDICT: Record<string, string> = { SUPPORTED: 'bg-emerald-50 text-emerald-700', PLAUSIBLE: 'bg-yellow-50 text-yellow-800', WEAK: 'bg-slate-100 text-slate-600', INSUFFICIENT_EVIDENCE: 'bg-slate-100 text-slate-500' };
const vt = (v: string) => v.replace(/_/g, ' ').toLowerCase();
const sgn = (n: number | null | undefined, d = 0) => (n == null || !isFinite(n) ? 'n/a' : `${n > 0 ? '+' : ''}${n.toFixed(d)}%`);

/** Summary of one district in plain language. Every sentence is built from numbers in the dossier; nothing is generated freely. */
export default function NidaanPanel({ x }: { x: Dossier }) {
  const [tab, setTab] = useState<(typeof TABS)[number]>('Summary');
  const inv = useMemo(() => (x.anomalies as any[]).filter((a) => a.investigated).sort((a, b) => (a.month < b.month ? 1 : -1)), [x]);
  const [sel, setSel] = useState(0);
  const a = inv[sel];
  const done = x.timeline.filter((t) => !t.partial && t.total != null);
  const last = done[done.length - 1], prev = done[done.length - 2];
  const dChg = last && prev && prev.total ? (last.total! / prev.total - 1) * 100 : null;
  const nChg = last?.national_index && prev?.national_index ? (last.national_index / prev.national_index - 1) * 100 : null;
  const pc = x.pincodes;
  const hyps = a ? [...(a.hypotheses as any[])].sort((p, q) => q.confidence - p.confidence) : [];
  const top = hyps[0];
  const fc = x.forecast;
  const actions = useMemo(() => buildDistrictActions(x), [x]);
  const evidence = useMemo(() => buildEvidence(x), [x]);
  const rec = actions.find((q) => q.kind === 'act') ?? actions[0];
  const untestable = hyps.filter((h) => h.verdict === 'INSUFFICIENT_EVIDENCE');

  return (
    <section className="panel flex h-full flex-col" aria-label="Nidaan AI district intelligence">
      <header className="mb-3 flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-gradient-to-br from-deep-800 to-brand-cyan text-white shadow"><ShieldCheck size={22} aria-hidden /></span>
          <div><h2 className="text-lg font-bold leading-tight">NIDAAN AI</h2><p className="text-sm text-slate-500">District intelligence</p></div>
        </div>
        <span className="chip bg-sky-50 text-brand" title="Rules and scores computed from the data; no free text generation">Evidence-based · rule-driven</span>
      </header>
      <div role="tablist" className="mb-4 grid grid-cols-4 gap-1 rounded-xl bg-sky-50/70 p-1">
        {TABS.map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`tab text-center text-[13px] ${tab === t ? 'tab-on' : ''}`}>{t}</button>)}
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-auto pr-1 text-sm">
        {tab === 'Summary' && (<>
          <div className="flex gap-3"><span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-orange-50 text-brand-orange"><AlertTriangle size={17} aria-hidden /></span>
            <div><p className="section-title">What is happening?</p>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-slate-700">
                {last && dChg != null && <li>{monthLabel(last.month)}: {fmtNumber(last.total!)} updates, {sgn(dChg, 1)} vs {monthLabel(prev.month)}{nChg != null ? ` (India ${sgn(nChg, 1)})` : ''}.</li>}
                {pc && pc.pins_total > 0 && pc.not_assessed_data_incomplete === 0 && <li>{pc.high_priority} of {pc.pins_total} active PINs fell at least 25% and at least 10 points more than India; {pc.review} more are in review.</li>}
                {pc && pc.not_assessed_data_incomplete > 0 && <li>PIN-level status is not assessed here because the source sheet for this state is cut at Excel's row limit.</li>}
                {a && <li>{monthLabel(a.month)} was an unusual drop: {sgn(a.change_pct)} against the recent average (India {sgn(a.national_change_pct)}). {a.outcome === 'EXPLAINED_BY_EVIDENCE' ? `Best-supported explanation: ${a.best_explanation?.name}.` : 'No explanation is supported by the evidence available.'}</li>}
                {!a && <li>No unusual district-specific drop in the last 12 complete months.</li>}
                {fc?.available && <li>Forecast: {sgn(fc.mean_change_vs_trailing_3m_pct)} on average vs the last three months; a drop of 25% or more in some month has an estimated {Math.round(fc.max_p_drop_25pct * 100)}% chance.</li>}
              </ul></div></div>
          <div className="flex gap-3"><span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-sky-50 text-brand"><Cog size={17} aria-hidden /></span>
            <div className="min-w-0 flex-1"><p className="section-title">Why might this be happening?</p>
              {a ? (<ul className="mt-1 space-y-1.5">
                {hyps.filter((h) => h.verdict !== 'INSUFFICIENT_EVIDENCE').slice(0, 4).map((h) => (
                  <li key={h.id} className="flex items-center justify-between gap-2"><span className="text-slate-700">{h.name}</span><span className={`chip shrink-0 ${VERDICT[h.verdict]}`}>{vt(h.verdict)} · {Math.round(h.confidence * 100)}%</span></li>))}
                {untestable.length > 0 && <li className="text-xs text-slate-500">{untestable.length} possible reason{untestable.length > 1 ? 's' : ''} cannot be tested yet: {untestable.map((h) => h.name.split(' (')[0].toLowerCase()).join('; ')}.</li>}
              </ul>) : <p className="mt-1 text-slate-600">Nothing to explain: no district-specific unusual drop.</p>}
            </div></div>
          <div><p className="section-title">Confidence</p>
            <div className="mt-1.5 flex items-center gap-3">
              <div className="h-3 flex-1 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-gradient-to-r from-brand-teal to-emerald-500" style={{ width: `${top ? Math.round(top.confidence * 100) : x.dcri.data_confidence === 'HIGH' ? 80 : x.dcri.data_confidence === 'MEDIUM' ? 55 : 30}%` }} /></div>
              <span className="w-12 text-right text-sm font-semibold">{top ? `${Math.round(top.confidence * 100)}%` : x.dcri.data_confidence.toLowerCase()}</span></div>
            <p className="mt-1 text-[11px] text-slate-500">{top ? 'Confidence of the top-ranked explanation, weighted by the share of its evidence that was available.' : 'Data confidence from the quality checks (no single explanation to score).'}</p></div>
          {rec && (<div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3"><p className="flex items-center gap-2 text-sm font-semibold"><Lightbulb size={16} className="text-amber-600" aria-hidden /> Recommended investigation</p>
            <p className="mt-1 text-slate-700">{rec.title}</p><button onClick={() => setTab('Actions')} className="mt-1 text-[12px] font-medium text-brand hover:underline">See all {actions.filter((q) => q.kind !== 'data').length} action{actions.filter((q) => q.kind !== 'data').length === 1 ? '' : 's'}</button><p className="mt-1 text-[11px] font-medium text-amber-800">Hypothesis · a human officer decides.</p></div>)}
          <button onClick={() => setTab('Evidence')} className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-deep-800 to-brand py-3 text-sm font-semibold text-white shadow hover:opacity-95">View detailed evidence <ArrowRight size={16} aria-hidden /></button>
        </>)}

        {tab === 'Evidence' && (<>{inv.length === 0 ? <p className="rounded-xl bg-emerald-50/70 p-3 text-sm text-emerald-800">No drop needed investigating: no fall in the last months was both unusual for this district and different from India. The evidence the diagnosis rests on is below.</p> : (<>
          <label className="block text-xs text-slate-500">Drop under review
            <select className="select mt-1 w-full" value={sel} onChange={(e) => setSel(+e.target.value)}>{inv.map((r, i) => <option key={r.month} value={i}>{monthLabel(r.month)} · {sgn(r.change_pct)} · {r.outcome === 'EXPLAINED_BY_EVIDENCE' ? 'explained' : 'unexplained'}</option>)}</select></label>
          <ul className="space-y-3">{hyps.map((h) => (
            <li key={h.id} className="rounded-xl bg-slate-50 p-3">
              <div className="flex items-start justify-between gap-2"><span className="font-medium">{h.name}</span><span className={`chip shrink-0 ${VERDICT[h.verdict]}`}>{vt(h.verdict)}</span></div>
              <p className="text-[11px] text-slate-500">Confidence {Math.round(h.confidence * 100)}% · evidence available {Math.round(h.evidence_completeness * 100)}%</p>
              <ul className="mt-1.5 space-y-0.5 text-xs text-slate-600">{(h.items as any[]).map((it) => <li key={it.label}>{it.available ? '●' : '○'} {it.label}: <span className="text-slate-500">{it.detail}</span></li>)}</ul>
            </li>))}</ul></>)}<EvidenceBoard groups={evidence} /></>)}

        {tab === 'Forecast' && (fc?.available ? (<>
          <div style={{ height: 210 }} role="img" aria-label="Forecast with 80 percent range"><ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={[...done.slice(-9).map((t) => ({ m: monthLabel(t.month), actual: t.total })), ...(fc.forecast as any[]).map((f) => ({ m: monthLabel(f.month), fc: f.forecast, band: [f.lo80, f.hi80] }))]} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2EEF9" /><XAxis dataKey="m" tick={{ fontSize: 10 }} /><YAxis tick={{ fontSize: 10 }} tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} /><Tooltip formatter={(v: any) => (Array.isArray(v) ? `${fmtNumber(v[0])} – ${fmtNumber(v[1])}` : fmtNumber(v))} />
              <Area dataKey="band" name="80% range" stroke="none" fill="#12B5FF" fillOpacity={0.2} /><Line dataKey="actual" name="Actual" stroke="#0B66C3" strokeWidth={2} dot={false} /><Line dataKey="fc" name="Forecast" stroke="#F28C28" strokeWidth={2} strokeDasharray="5 4" />
            </ComposedChart></ResponsiveContainer></div>
          <p className="text-xs text-slate-500">Method: {fc.method}. Used only because it beat a naive baseline in back-testing. The shaded range is an 80% interval from past forecast errors.</p>
          <ul className="space-y-1">{(fc.forecast as any[]).map((f) => <li key={f.month} className="flex justify-between"><span>{monthLabel(f.month)}</span><span>{fmtNumber(f.forecast)} <span className="text-slate-500">({sgn(f.change_vs_trailing_3m_pct)} vs last 3 months)</span></span></li>)}</ul></>)
          : <p className="text-slate-600">No reliable forecast: not enough history, or the model did not beat a simple baseline.</p>)}

        {tab === 'Actions' && <ActionsList actions={actions} />}
      </div>
    </section>
  );
}

const STRENGTH: Record<DistrictAction['strength'], string> = { STRONG: 'bg-emerald-50 text-emerald-700', MODERATE: 'bg-yellow-50 text-yellow-800', WEAK: 'bg-slate-100 text-slate-600', INFO: 'bg-sky-50 text-sky-700' };
const KIND = { act: { icon: Wrench, tone: 'text-brand', label: 'Action' }, watch: { icon: Eye, tone: 'text-emerald-600', label: 'Watch' }, data: { icon: Database, tone: 'text-slate-400', label: 'Data gap' } } as const;

/** Actions tab: what to do, why (evidence), what is still unknown, and links to the places to act. */
function ActionsList({ actions }: { actions: DistrictAction[] }) {
  return (
    <div>
      <ol className="space-y-3">{actions.map((r, i) => { const K = KIND[r.kind]; return (
        <li key={r.key} className={`rounded-xl border p-3 ${r.kind === 'data' ? 'border-dashed border-slate-200 bg-slate-50/60' : 'border-sky-100'}`}>
          <div className="flex items-start justify-between gap-2">
            <p className="flex items-start gap-2 font-semibold"><K.icon size={16} className={`mt-0.5 shrink-0 ${K.tone}`} aria-hidden />{r.kind === 'data' ? '' : `${i + 1}. `}{r.title}</p>
            <span className={`chip shrink-0 text-[10px] ${STRENGTH[r.strength]}`}>{r.strength === 'INFO' ? K.label.toLowerCase() : `${r.strength.toLowerCase()} evidence`}</span>
          </div>
          <p className="mt-1 text-slate-700">{r.action}</p>
          {r.evidence.length > 0 && <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-xs text-slate-600">{r.evidence.map((e) => <li key={e}>{e}</li>)}</ul>}
          {r.unknown.length > 0 && <p className="mt-1.5 text-[11px] text-slate-500">Still unknown: {r.unknown.join('; ')}</p>}
          {r.links.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">{r.links.map((l) => <Link key={l.to + l.label} to={l.to} className="chip bg-sky-50 text-[11px] text-brand hover:bg-sky-100">{l.label} →</Link>)}</div>}
        </li>); })}</ol>
      <p className="mt-3 text-[11px] font-medium text-amber-800">Every action is a suggestion built from this district's figures. A human officer decides.</p>
    </div>
  );
}

const BASIS_TONE: Record<string, string> = { Observed: 'bg-sky-50 text-sky-700', Derived: 'bg-violet-50 text-violet-700', Estimate: 'bg-amber-50 text-amber-800', Survey: 'bg-teal-50 text-teal-700', 'Not available': 'bg-slate-100 text-slate-500' };
const VALUE_TONE = { bad: 'text-red-600', good: 'text-emerald-600', neutral: 'text-slate-800' } as const;

/** Evidence tab: every figure behind the diagnosis, grouped, with its source type. */
function EvidenceBoard({ groups }: { groups: EvGroup[] }) {
  return (
    <div className="mt-4 space-y-4">
      {groups.map((g) => (
        <section key={g.title}>
          <p className="section-title">{g.title}</p>
          <p className="mb-1.5 text-[11px] text-slate-500">{g.why}</p>
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-100">
            {g.items.map((it, i) => (
              <li key={i} className="flex items-start justify-between gap-3 px-3 py-2">
                <div className="min-w-0"><p className="text-[13px] text-slate-700">{it.label}</p>{it.note && <p className="text-[11px] text-slate-500">{it.note}</p>}</div>
                <div className="shrink-0 text-right"><p className={`text-[13px] font-semibold ${VALUE_TONE[it.tone ?? 'neutral']}`}>{it.value}</p><span className={`chip mt-0.5 text-[9px] ${BASIS_TONE[it.basis]}`}>{it.basis.toLowerCase()}</span></div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <p className="text-[11px] text-slate-500"><b>Observed</b> = counted in the source data · <b>Derived</b> = calculated from observed figures · nothing here is a model guess.</p>
    </div>
  );
}
