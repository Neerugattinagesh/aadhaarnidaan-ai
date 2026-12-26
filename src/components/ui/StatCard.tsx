import type { LucideIcon } from 'lucide-react';

interface Props {
  label: string;
  value: string;
  hint?: string;
  icon: LucideIcon;
  tone?: 'blue' | 'green' | 'orange' | 'red';
}

const tones = {
  blue: 'bg-sky-50 text-brand',
  green: 'bg-emerald-50 text-brand-green',
  orange: 'bg-orange-50 text-brand-orange',
  red: 'bg-red-50 text-red-600',
};

export default function StatCard({ label, value, hint, icon: Icon, tone = 'blue' }: Props) {
  return (
    <div className="panel flex items-center gap-3 !p-4">
      <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-xl ${tones[tone]}`}>
        <Icon size={22} aria-hidden />
      </span>
      <div className="min-w-0">
        <p className="text-sm leading-tight text-slate-500">{label}</p>
        <p className="text-xl font-semibold leading-tight">{value}</p>
        {hint && <p className="text-xs leading-tight text-slate-400">{hint}</p>}
      </div>
    </div>
  );
}
