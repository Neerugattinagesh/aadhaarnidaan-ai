import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity, BellRing, Fingerprint, UserPlus, Users, ArrowLeftRight, Building2, ClipboardList, Database, FileBarChart, FileSearch, Globe2, History, LayoutDashboard, Layers, LogOut, Map, MapPin, MapPinned,
  Menu, MessagesSquare, Tent, Settings, ShieldCheck, SearchX, TrendingUp, X, type LucideIcon,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import AgentChat from '@/components/agent/AgentChat';
import GlobalSearch from './GlobalSearch';
import SectionBoundary from '@/components/ui/SectionBoundary';
import { diagnosisApi } from '@/services/diagnosisApi';
import type { AnomalyRow } from '@/types/diagnosis';

interface Item { to: string; label: string; icon: LucideIcon; end?: boolean }
const GROUPS: { title: string; items: Item[] }[] = [
  { title: 'Intelligence', items: [
    { to: '/diagnosis', label: 'Overview', icon: LayoutDashboard, end: true },
    { to: '/national', label: 'Geographic Intelligence', icon: Globe2 },
    { to: '/diagnosis/state', label: 'State Intelligence', icon: Map },
    { to: '/diagnosis/district', label: 'District Intelligence', icon: Building2 },
    { to: '/diagnosis/pincodes', label: 'Pincode Intelligence', icon: MapPinned },
    { to: '/village', label: 'Village Camp Planner', icon: Tent },
    { to: '/diagnosis/biometric', label: 'Biometric Updates', icon: Fingerprint },
    { to: '/diagnosis/demographic', label: 'Demographic Updates', icon: Users },
    { to: '/diagnosis/migration', label: 'Migration (Census 2011)', icon: ArrowLeftRight },
    { to: '/mbu', label: 'MBU Dashboard', icon: Fingerprint },
    { to: '/diagnosis/schemes', label: 'Schemes & Services', icon: Users },
    { to: '/diagnosis/backward', label: 'Backward Districts', icon: Users },
    { to: '/centre', label: 'Aadhaar Centres', icon: MapPin },
  ] },
  { title: 'Investigation', items: [
    { to: '/diagnosis/anomalies', label: 'Anomaly Investigation', icon: SearchX },
    { to: '/diagnosis/enrolment-review', label: 'Enrolment Review', icon: UserPlus },
    { to: '/diagnosis/forecast', label: 'Demand Forecast', icon: TrendingUp },
    { to: '/diagnosis/citizen-reports', label: 'Citizen Reports', icon: MessagesSquare },
    { to: '/diagnosis/evidence', label: 'Evidence Explorer', icon: FileSearch },
    { to: '/diagnosis/recommendations', label: 'Recommendations', icon: ClipboardList },
  ] },
  { title: 'Governance', items: [
    { to: '/diagnosis/reports', label: 'Reports', icon: FileBarChart },
    { to: '/diagnosis/about', label: 'Data Sources', icon: Database },
    { to: '/diagnosis/audit', label: 'Audit Logs', icon: History },
    { to: '/diagnosis/settings', label: 'Settings', icon: Settings },
  ] },
];
export const SUBLEVEL_ICONS = { Layers, Activity };

function Bell() {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<AnomalyRow[]>([]);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { diagnosisApi.anomalies().then(setRows).catch(() => undefined); }, []);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  const un = rows.filter((r) => r.outcome === 'UNEXPLAINED_MANUAL_REVIEW');
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-label={`Review queue, ${un.length} unexplained drops`} className="relative grid h-11 w-11 place-items-center rounded-full border border-sky-100 bg-white text-brand shadow-sm hover:bg-sky-50">
        <BellRing size={18} aria-hidden />
        {un.length > 0 && <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">{un.length}</span>}
      </button>
      {open && (
        <div className="absolute right-0 top-14 z-50 w-80 overflow-hidden rounded-2xl border border-sky-100 bg-white shadow-xl">
          <p className="border-b border-sky-50 px-4 py-3 text-sm font-semibold">Review queue <span className="font-normal text-slate-500">· drops with no supported explanation</span></p>
          <ul className="max-h-80 overflow-auto">
            {un.slice(0, 8).map((r) => (
              <li key={r.key + r.month}>
                <Link onClick={() => setOpen(false)} to={`/diagnosis/${encodeURIComponent(r.key)}`} className="block px-4 py-2.5 text-sm hover:bg-sky-50">
                  <span className="font-medium">{r.district}</span> <span className="text-xs text-slate-500">{r.state}</span>
                  <span className="block text-xs text-slate-500">{r.month}: {r.change_pct.toFixed(0)}% vs recent average</span>
                </Link>
              </li>
            ))}
            {un.length === 0 && <li className="px-4 py-3 text-sm text-slate-500">Nothing waiting.</li>}
          </ul>
          <Link onClick={() => setOpen(false)} to="/diagnosis/anomalies" className="block border-t border-sky-50 px-4 py-2.5 text-center text-sm font-medium text-brand hover:bg-sky-50">Open anomaly investigation</Link>
        </div>
      )}
    </div>
  );
}

export default function DashboardLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const signOut = () => { void logout().finally(() => navigate('/login', { replace: true })); };
  const initials = (user?.name ?? 'U').split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase();

  return (
    <div className="flex min-h-screen">
      <aside className={`fixed inset-y-0 left-0 z-40 flex w-[17rem] transform flex-col bg-gradient-to-b from-deep-950 via-deep-900 to-deep-800 text-white transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex items-center justify-between px-4 pb-2 pt-4">
          <Link to="/diagnosis" className="rounded-2xl bg-white px-3 py-2 shadow-lg"><img src="/assets/logo.png" alt="AadhaarNidaan AI" className="h-12 w-auto" /></Link>
          <button className="lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu"><X size={20} /></button>
        </div>
        <nav aria-label="Main" className="flex-1 space-y-4 overflow-y-auto px-3 pb-4 pt-3">
          {GROUPS.map((g) => (
            <div key={g.title}>
              <p className="mb-1 px-3 text-[10px] font-bold uppercase tracking-[0.14em] text-sky-300/70">{g.title}</p>
              <div className="space-y-0.5">
                {g.items.map(({ to, label, icon: Icon, end }) => (
                  <NavLink key={to} to={to} end={end} onClick={() => setOpen(false)}
                    className={({ isActive }) => `group flex items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-medium transition ${isActive ? 'bg-white/15 text-white shadow-inner ring-1 ring-white/20' : 'text-sky-100/80 hover:bg-white/8 hover:text-white'}`}>
                    {({ isActive }) => (<><Icon size={17} aria-hidden className={isActive ? 'text-brand-cyan' : 'text-sky-300/80 group-hover:text-brand-cyan'} />{label}</>)}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>
        <div className="m-3 rounded-2xl bg-white/8 p-3 text-[11px] leading-snug text-sky-100/80 ring-1 ring-white/10">
          <p className="mb-1 flex items-center gap-1.5 font-semibold text-white"><ShieldCheck size={14} aria-hidden /> Evidence, not verdicts</p>
          Scores prioritise where to look. Every suggestion is a hypothesis and needs a person's decision.
        </div>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={() => setOpen(false)} aria-hidden />}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-[4.5rem] items-center gap-3 border-b border-white/60 bg-white/75 px-4 backdrop-blur-md lg:px-8">
          <button className="lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Menu size={22} /></button>
          <GlobalSearch />
          <div className="ml-auto flex items-center gap-3">
            <span className="hidden items-center gap-2 rounded-full bg-brand-teal px-4 py-2 text-[11px] font-bold uppercase tracking-wider text-white shadow-sm md:inline-flex" title="Only the supplied public and administrative datasets are used. No personal Aadhaar data.">
              <span className="h-1.5 w-1.5 rounded-full bg-white" aria-hidden /> Public data mode
            </span>
            <Bell />
            <div className="flex items-center gap-3 rounded-2xl border border-sky-100 bg-white px-3 py-1.5 shadow-sm">
              <span className="grid h-9 w-9 place-items-center rounded-full bg-gradient-to-br from-brand to-brand-cyan text-xs font-bold text-white">{initials}</span>
              <div className="hidden text-left leading-tight sm:block">
                <p className="text-sm font-semibold">{user?.name}</p>
                <p className="text-[11px] text-slate-500">{user?.role} · {user?.method === 'sso' ? 'SSO' : 'Official login'}</p>
              </div>
              <button onClick={signOut} aria-label="Sign out" className="rounded-lg p-2 text-slate-500 hover:bg-sky-50 hover:text-brand"><LogOut size={16} /></button>
            </div>
          </div>
        </header>
        <main className="flex-1 p-4 lg:p-8"><RouteBoundary /></main>
        <footer className="border-t border-white/60 bg-white/60 px-8 py-3 text-[11px] text-slate-500">
          <span className="font-semibold text-brand-navy">AadhaarNidaan AI</span> · Diagnose. Predict. Explain. Recommend. · Role-based access · Audit-ready · Built from supplied datasets only
        </footer>
      </div>
      <AgentChat />
    </div>
  );
}

/** A page that fails to draw shows a message instead of blanking the app; moving to another page clears it. */
function RouteBoundary() {
  const loc = useLocation();
  return <SectionBoundary name="This page" resetKey={loc.pathname}><Outlet /></SectionBoundary>;
}
