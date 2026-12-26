import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, CheckCircle2, ClipboardCopy, HelpCircle, MapPin, MinusCircle, PlusCircle, School, Search, Tent } from 'lucide-react';
import PageHeader from '@/components/ui/PageHeader';
import Panel from '@/components/ui/Panel';
import Loading from '@/components/ui/Loading';
import { useAsync } from '@/hooks/useAsync';
import { diagnosisApi } from '@/services/diagnosisApi';
import { decide, RULES, VERDICT_TEXT, villageApi, villageReport, type Decision, type PinRec, type Village } from '@/services/villageCamp';
import { searchVillages, type Hit } from '@/services/searchIndex';
import { monthLabel } from '@/components/diagnosis/bits';

const villagePath = (pin: string, name: string) => `/village/${pin}/${encodeURIComponent(name)}`;
const STATUS_TXT: Record<string, string> = { HIGH_PRIORITY: 'High priority (fell sharply)', REVIEW: 'Review', RECORDS_MOVED: 'Records moved to another district (not a real fall)', WATCH: 'Watch', NORMAL: 'Normal', LOW_VOLUME: 'Low volume', NOT_ASSESSED_DATA_INCOMPLETE: 'Not assessed (data incomplete)' };
const COORD_TXT: Record<string, string> = { OK: 'Village location', SHARED: 'Shared point (approx.)', PIN: 'PIN centre (approx.)', SUSPECT: 'PIN centre (village point looked wrong)', NONE: 'No location' };

/** Village search box used on the landing page. */
function VillageSearch({ autoFocus = false }: { autoFocus?: boolean }) {
  const nav = useNavigate();
  const [q, setQ] = useState(''); const [hits, setHits] = useState<Hit[]>([]); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true; const t = setTimeout(() => {
      if (q.trim().length < 2) { setHits([]); return; }
      setBusy(true); setErr(null);
      searchVillages(q, 40).then((h) => live && setHits(h)).catch((e: Error) => live && setErr(e.message)).finally(() => live && setBusy(false));
    }, 200);
    return () => { live = false; clearTimeout(t); };
  }, [q]);
  return (
    <div>
      <label className="flex h-12 items-center gap-2 rounded-full border border-sky-100 bg-white px-4 shadow-sm focus-within:ring-2 focus-within:ring-brand-cyan/40">
        <Search size={18} className="text-slate-400" aria-hidden />
        <input autoFocus={autoFocus} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Village name, e.g. Ravangla, or 'Ravangla Namchi'" aria-label="Search village"
          className="w-full bg-transparent text-sm outline-none placeholder:text-slate-400" />
      </label>
      {busy && <p className="mt-3 text-sm text-slate-500">Searching villages…</p>}
      {err && <p role="alert" className="mt-3 text-sm text-red-700">{err}</p>}
      {!busy && !err && q.trim().length >= 2 && hits.length === 0 && <p className="mt-3 text-sm text-slate-500">No village matches “{q.trim()}”. Try another spelling, or add the district name.</p>}
      {hits.length > 0 && (
        <ul className="mt-3 divide-y divide-sky-50 overflow-hidden rounded-2xl border border-sky-100 bg-white">
          {hits.map((h) => (
            <li key={h.to}><button onClick={() => nav(h.to)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-sky-50">
              <MapPin size={15} className="text-emerald-600" aria-hidden /><span className="font-medium">{h.label}</span><span className="text-xs text-slate-500">{h.sub}</span>
            </button></li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** /village : search and an explanation of the rules. */
export function VillageCampHome() {
  return (
    <>
      <PageHeader title="Village Camp Planner" subtitle="Search a village to see whether an Aadhaar camp should be arranged there, and why." crumbs={[{ label: 'Intelligence', to: '/diagnosis' }, { label: 'Village Camp Planner' }]} />
      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Panel title="Find a village" subtitle="About 1.57 lakh villages and localities from the India Post pincode directory, each mapped to its PIN"><VillageSearch autoFocus /></Panel>
        <Panel title="How the decision is made" subtitle="Two scores, every point shown with its reason">
          <ul className="space-y-2 text-sm text-slate-600">
            <li><b>Access</b> (village): nearest centre doing new enrolments ≥ {RULES.enrolFarKm} km +2, {RULES.enrolMidKm}–{RULES.enrolFarKm} km +1, under {RULES.enrolNearKm} km −2; no centre within 5 km +1; 2+ centres within 5 km −1; no centre in the PIN +1.</li>
            <li><b>Need</b> (PIN and district): {RULES.studentsMany}+ students in far schools +2 ({RULES.studentsSome}+ → +1); PIN activity fell {Math.abs(RULES.dropPct)}%+ with no centre +1; district 5–17 update rate in the lowest quarter +1; deprived or aspirational district +1.</li>
            <li><b>Decision</b>: access ≥ 2 and need ≥ 1 → arrange a camp; access ≥ 2 alone → worth considering; centre close (access ≤ −1) → no camp, or an awareness drive if need ≥ 2.</li>
            <li className="text-xs text-slate-500">Distances are straight lines. Centre opening hours, capacity and village population are not in the data, so an officer should confirm before booking.</li>
          </ul>
        </Panel>
      </div>
    </>
  );
}

function PointRow({ p }: { p: Decision['points'][number] }) {
  const Icon = p.pts > 0 ? PlusCircle : p.pts < 0 ? MinusCircle : HelpCircle;
  const tone = p.pts > 0 ? (p.side === 'access' ? 'text-orange-600' : 'text-red-600') : p.pts < 0 ? 'text-emerald-600' : 'text-slate-400';
  return (
    <li className="flex gap-3 py-2 text-sm">
      <Icon size={18} className={`mt-0.5 shrink-0 ${tone}`} aria-hidden />
      <div className="min-w-0"><span className={`mr-2 font-semibold ${tone}`}>{p.pts > 0 ? '+' : ''}{p.pts}</span><span className="chip mr-2 bg-slate-100 text-[10px] text-slate-500">{p.basis}</span>{p.text}</div>
    </li>
  );
}

/** /village/:pin/:name : the camp check for one village. */
export default function VillageCamp() {
  const { pin = '', name = '' } = useParams();
  const vname = decodeURIComponent(name);
  const rec = useAsync(() => villageApi.pin(pin), [pin]);
  const p = rec.data as PinRec | null | undefined;
  const dos = useAsync(() => (p?.key ? diagnosisApi.district(p.key) : Promise.resolve(null)), [p?.key]);
  const [copied, setCopied] = useState(false);
  const v: Village | undefined = useMemo(() => p?.villages.find((x) => x.name === vname) ?? p?.villages.find((x) => x.name.toLowerCase() === vname.toLowerCase()), [p, vname]);
  const d = useMemo(() => (p && v && !dos.loading ? decide(v, p, dos.data ?? undefined) : null), [p, v, dos.loading, dos.data]);
  const others = useMemo(() => (p && !dos.loading ? p.villages.map((x) => ({ x, d: decide(x, p, dos.data ?? undefined) })) : []), [p, dos.loading, dos.data]);

  if (rec.error) return <div role="alert" className="panel text-sm text-red-700">{rec.error}</div>;
  if (rec.loading || dos.loading) return <Loading label="Checking the village" />;
  if (!p) return <div className="panel text-sm">PIN {pin} is not in the India Post directory. <Link className="text-brand underline" to="/village">Search again</Link>.</div>;
  if (!v || !d) return <div className="panel text-sm">No village called “{vname}” in PIN {pin}. <Link className="text-brand underline" to="/village">Search again</Link>.</div>;

  const vt = VERDICT_TEXT[d.verdict];
  const months = p.activity?.months ?? [];
  const chart = (p.activity?.series ?? []).map((val, i) => ({ m: months[i] ? monthLabel(months[i]) : String(i + 1), v: val }));
  const order = ['CAMP_RECOMMENDED', 'CAMP_WORTH_CONSIDERING', 'OUTREACH_NOT_CAMP', 'NOT_NEEDED', 'CANNOT_DECIDE'];
  const sorted = [...others].sort((a, b) => order.indexOf(a.d.verdict) - order.indexOf(b.d.verdict) || b.d.access - a.d.access);
  const copy = () => { navigator.clipboard?.writeText(villageReport(v, p, d)).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => undefined); };

  return (
    <>
      <PageHeader title={v.name} subtitle={`PIN ${p.pin} · ${p.district ?? p.post_district}, ${p.state} · ${v.type === 'BO' ? 'branch post office (village)' : v.type === 'HO' ? 'head post office' : 'sub post office (town or locality)'}`}
        crumbs={[{ label: 'Village Camp Planner', to: '/village' }, ...(p.key ? [{ label: p.district ?? '', to: `/diagnosis/${encodeURIComponent(p.key)}?pin=${p.pin}` }] : []), { label: v.name }]}
        controls={<button onClick={copy} className="flex items-center gap-2 rounded-full border border-sky-100 bg-white px-4 py-2 text-sm shadow-sm hover:bg-sky-50"><ClipboardCopy size={15} aria-hidden />{copied ? 'Copied' : 'Copy report'}</button>} />

      <section className={`mb-6 flex flex-wrap items-center gap-5 rounded-2xl p-5 text-white shadow ${vt.tone}`} aria-live="polite">
        <span className="grid h-14 w-14 place-items-center rounded-2xl bg-white/20">{d.verdict === 'CAMP_RECOMMENDED' ? <Tent size={28} aria-hidden /> : d.verdict === 'CANNOT_DECIDE' ? <HelpCircle size={28} aria-hidden /> : <CheckCircle2 size={28} aria-hidden />}</span>
        <div className="min-w-0 flex-1"><p className="text-xs uppercase tracking-wider text-white/80">Camp decision</p><h2 className="text-2xl font-bold">{vt.title}</h2><p className="text-sm text-white/90">{d.summary}</p></div>
        <div className="flex gap-3 text-center">
          <div className="rounded-xl bg-white/15 px-4 py-2"><p className="text-[11px] text-white/80">Access</p><p className="text-2xl font-bold">{d.access > 0 ? '+' : ''}{d.access}</p><p className="text-[10px] text-white/70">2+ = hard to reach</p></div>
          <div className="rounded-xl bg-white/15 px-4 py-2"><p className="text-[11px] text-white/80">Need</p><p className="text-2xl font-bold">{d.need > 0 ? '+' : ''}{d.need}</p><p className="text-[10px] text-white/70">1+ = demand seen</p></div>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Why" subtitle="Each point and where it comes from">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Access</h3>
          <ul className="mb-3 divide-y divide-slate-50">{d.points.filter((x) => x.side === 'access').map((x, i) => <PointRow key={i} p={x} />)}{!d.points.some((x) => x.side === 'access') && <li className="py-2 text-sm text-slate-500">No distance could be measured.</li>}</ul>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Need</h3>
          <ul className="divide-y divide-slate-50">{d.points.filter((x) => x.side === 'need').map((x, i) => <PointRow key={i} p={x} />)}{!d.points.some((x) => x.side === 'need') && <li className="py-2 text-sm text-slate-500">No demand signal found in the data (this is not proof there is no demand).</li>}</ul>
        </Panel>
        <div className="space-y-6">
          {d.campTypes.length > 0 && <Panel title="Suggested action"><ul className="list-disc space-y-1.5 pl-5 text-sm">{d.campTypes.map((x) => <li key={x}>{x}</li>)}</ul></Panel>}
          {d.caveats.length > 0 && <Panel title="Check first" action={<AlertTriangle size={18} className="text-amber-500" aria-hidden />}><ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-700">{d.caveats.map((x) => <li key={x}>{x}</li>)}</ul></Panel>}
          <Panel title="Not known from the data"><ul className="list-disc space-y-1 pl-5 text-sm text-slate-500">{d.unknown.map((x) => <li key={x}>{x}</li>)}</ul></Panel>
        </div>

        <Panel title="Nearest listed Aadhaar centres" subtitle={`Straight-line distance from ${COORD_TXT[v.coord].toLowerCase()}`}>
          {v.near ? (
            <table className="w-full text-sm"><thead><tr className="text-left text-xs text-slate-400"><th className="py-1">Centre</th><th>Services</th><th className="text-right">km</th></tr></thead>
              <tbody className="divide-y divide-slate-50">
                {[...v.near, ...(v.enrol && !v.near.some((c) => c.name === v.enrol!.name && c.place === v.enrol!.place) ? [v.enrol] : [])].map((c, i) => (
                  <tr key={i}><td className="py-2"><p className="font-medium">{c.name}</p><p className="text-xs text-slate-500">{c.place} · PIN {c.pin}</p></td><td className="text-xs">{c.type}</td><td className="text-right font-semibold">{c.km}</td></tr>
                ))}
              </tbody></table>
          ) : <p className="text-sm text-slate-500">No location for this village.</p>}
          {v.c5 != null && <p className="mt-3 text-xs text-slate-500">Within 5 km: {v.c5} centres. Within 10 km: {v.c10} centres, {v.e10} of them do new enrolments. In PIN {p.pin}: {p.centres} listed ({p.enrol_centres} do new enrolments).</p>}
        </Panel>

        <Panel title={`Aadhaar activity in PIN ${p.pin}`} subtitle={p.activity ? `${STATUS_TXT[p.activity.status] ?? p.activity.status} · last complete month ${p.activity.last.toLocaleString('en-IN')} vs 3-month mean ${p.activity.trailing_3m_mean.toLocaleString('en-IN')} (${p.activity.change_pct == null ? 'n/a' : (p.activity.change_pct > 0 ? '+' : '') + p.activity.change_pct + '%'}; India ${p.national_change_pct ?? 'n/a'}%)` : 'No activity rows for this PIN'}>
          {chart.length ? (
            <div className="h-48"><ResponsiveContainer><BarChart data={chart}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#eef2f7" /><XAxis dataKey="m" tick={{ fontSize: 10 }} interval={1} /><YAxis tick={{ fontSize: 10 }} width={40} /><Tooltip formatter={(x: number) => [x.toLocaleString('en-IN'), 'Updates and enrolments']} /><Bar dataKey="v" fill="#0ea5e9" radius={[3, 3, 0, 0]} /></BarChart></ResponsiveContainer></div>
          ) : <p className="text-sm text-slate-500">The update files have no rows for this PIN.</p>}
          <p className="mt-2 text-xs text-slate-500">Counts are transactions for the whole PIN (biometric + demographic updates), not unique people, and cannot be split by village.</p>
        </Panel>

        <Panel title="Large schools far from a centre" subtitle={`In PIN ${p.pin}; schools 5 km or more from a listed centre`} action={<School size={18} className="text-brand" aria-hidden />}>
          {p.far_schools.length ? (
            <ul className="divide-y divide-slate-50 text-sm">{p.far_schools.map((s) => <li key={s.school} className="flex justify-between gap-3 py-2"><span>{s.school}</span><span className="shrink-0 text-slate-500">{s.students.toLocaleString('en-IN')} students · {s.km} km</span></li>)}</ul>
          ) : <p className="text-sm text-slate-500">None listed in this PIN.</p>}
          {p.far_schools_n > p.far_schools.length && <p className="mt-2 text-xs text-slate-500">Showing {p.far_schools.length} of {p.far_schools_n}; {p.far_students.toLocaleString('en-IN')} students in all.</p>}
        </Panel>

        <Panel title={`All ${p.villages.length} villages and localities in PIN ${p.pin}`} subtitle="Same rules, village by village: use this to pick the camp location">
          <ul className="max-h-80 divide-y divide-slate-50 overflow-y-auto text-sm">
            {sorted.map(({ x, d: dd }) => (
              <li key={x.name}><Link to={villagePath(p.pin, x.name)} className={`flex items-center justify-between gap-3 px-1 py-2 hover:bg-sky-50 ${x.name === v.name ? 'bg-sky-50 font-semibold' : ''}`}>
                <span>{x.name} <span className="text-xs font-normal text-slate-400">{x.enrol ? `${x.enrol.km} km to enrolment centre` : 'no location'}</span></span>
                <span className={`chip shrink-0 text-[11px] ${VERDICT_TEXT[dd.verdict].chip}`}>{VERDICT_TEXT[dd.verdict].title}</span>
              </Link></li>
            ))}
          </ul>
        </Panel>
      </div>
      <p className="mt-6 text-xs text-slate-500">Sources: India Post All India Pincode Directory (data.gov.in, GODL-India) for village names, PINs and locations; the project's centre list, school list, PIN activity and district dossiers for everything else. A recommendation for an officer to decide, not a verdict.</p>
    </>
  );
}
