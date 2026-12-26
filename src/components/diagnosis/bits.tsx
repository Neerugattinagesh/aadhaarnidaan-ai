import type { Tier } from '@/types/diagnosis';

export const TIER_COLOR: Record<string, string> = { CRITICAL: '#B91C1C', HIGH: '#F28C28', MODERATE: '#E5B800', LOW: '#22A06B' };
const TIER_BG: Record<string, string> = {
  CRITICAL: 'bg-red-50 text-red-700', HIGH: 'bg-orange-50 text-orange-700', MODERATE: 'bg-yellow-50 text-yellow-800', LOW: 'bg-emerald-50 text-emerald-700',
};

export function TierBadge({ tier }: { tier: Tier | null }) {
  if (!tier) return <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500">Not ranked</span>;
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${TIER_BG[tier]}`}>{tier}</span>;
}

export const COMPONENT_LABEL: Record<string, string> = {
  access: 'Access to centres', structural_activity: 'Update activity per 1,000 people', instability: 'Unusual monthly drops',
  forecast: 'Forecast direction', network: 'Network quality', child_mbu: 'Child biometric updates (proxy)',
};

export const ACTION_LABEL = (code: string | null) => (code ? code.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase()) : '—');

export function ConfidenceDot({ level }: { level: string }) {
  const c = level === 'HIGH' ? 'bg-emerald-500' : level === 'MEDIUM' ? 'bg-yellow-400' : 'bg-red-400';
  return <span className="inline-flex items-center gap-1.5 text-xs text-slate-600"><span className={`h-2 w-2 rounded-full ${c}`} aria-hidden />{level.toLowerCase()}</span>;
}

export function Caveat({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">{children}</p>;
}

export const STATUS_STYLE: Record<string, { label: string; cls: string; color: string }> = {
  HIGH_PRIORITY: { label: 'High priority', cls: 'bg-red-50 text-red-700', color: '#DC2626' },
  REVIEW: { label: 'Review', cls: 'bg-sky-50 text-sky-700', color: '#0EA5E9' },
  RECORDS_MOVED: { label: 'Records moved', cls: 'bg-violet-50 text-violet-700', color: '#8B5CF6' },
  WATCH: { label: 'Watch', cls: 'bg-amber-50 text-amber-800', color: '#F59E0B' },
  NORMAL: { label: 'Normal', cls: 'bg-emerald-50 text-emerald-700', color: '#22A06B' },
  LOW_VOLUME: { label: 'Low volume', cls: 'bg-slate-100 text-slate-500', color: '#94A3B8' },
  NOT_ASSESSED_DATA_INCOMPLETE: { label: 'Not assessed', cls: 'bg-slate-100 text-slate-500', color: '#94A3B8' },
};
export function StatusChip({ status }: { status: string }) {
  const s = STATUS_STYLE[status] ?? STATUS_STYLE.LOW_VOLUME;
  return <span className={`chip ${s.cls}`}>{s.label}</span>;
}

export function Sparkline({ values, color = '#0B66C3', w = 84, h = 24 }: { values: number[]; color?: string; w?: number; h?: number }) {
  if (values.length < 2) return null;
  const mx = Math.max(...values), mn = Math.min(...values), r = mx - mn || 1;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * (w - 2) + 1},${h - 2 - ((v - mn) / r) * (h - 4)}`).join(' ');
  return <svg width={w} height={h} role="img" aria-label="12-month trend"><polyline points={pts} fill="none" stroke={color} strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" /></svg>;
}

export function Pending({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border-2 border-dashed border-sky-200 bg-sky-50/40 p-4">
      <p className="text-sm font-semibold text-brand-navy">{title}</p>
      <p className="mt-1 text-xs leading-relaxed text-slate-600">{children}</p>
    </div>
  );
}

export const monthLabel = (m: string) => { const [y, mo] = m.split('-'); return `${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][+mo - 1]} ${y.slice(2)}`; };

export const FLAG_LABEL: Record<string, string> = {
  ADULT_ENROLMENT_HIGH: 'Adult (18+) enrolments high', CHILD_0_5_ENROLMENT_HIGH: 'Age 0–5 enrolments high', TOTAL_ENROLMENT_HIGH: 'Total enrolments high',
  ENROLMENT_CONCENTRATED_IN_FEW_PINS: 'Concentrated in 3 PINs', ONE_MONTH_SPIKE: 'One-month spike', HIGH_EXACT_DUPLICATE_SHARE: 'Many exact duplicate rows',
};
export const SAT_LABEL: Record<string, string> = {
  LOW_SATURATION_BACKLOG_PLAUSIBLE: 'State saturation is still low, so adults enrolling is plausible backlog', MID_SATURATION: 'State saturation is mid-range',
  HIGH_SATURATION_NEW_ADULTS_UNEXPECTED: 'State saturation is already high, so many new adult enrolments are less expected', UNKNOWN: 'State saturation unknown', NOT_RELEVANT: '',
};
export function ReviewChip({ level }: { level: string | null }) {
  const m: Record<string, [string, string]> = { REVIEW: ['Enrolment review', 'bg-orange-50 text-orange-700'], WATCH: ['Watch', 'bg-amber-50 text-amber-800'], NO_SIGNAL: ['No signal', 'bg-emerald-50 text-emerald-700'], NOT_ASSESSED_NO_POPULATION_DENOMINATOR: ['Not assessed', 'bg-slate-100 text-slate-500'], NO_ENROLMENT_RECORDS: ['No records', 'bg-slate-100 text-slate-500'] };
  const [t, c] = m[level ?? ''] ?? ['—', 'bg-slate-100 text-slate-500'];
  return <span className={`chip ${c}`}>{t}</span>;
}
