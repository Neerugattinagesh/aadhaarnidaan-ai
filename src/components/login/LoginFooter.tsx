import { BarChart3, Eye, FileText, Layers } from 'lucide-react';

const items = [
  { icon: Eye, label: 'Citizen-Centric' },
  { icon: FileText, label: 'Transparent' },
  { icon: BarChart3, label: 'Accountable' },
  { icon: Layers, label: 'Better Public Services' },
];

function Flag() {
  return (
    <svg viewBox="0 0 64 44" className="h-11 w-16" role="img" aria-label="Flag of India">
      <defs>
        <clipPath id="wave">
          <path d="M2 6 C16 0 24 12 38 6 S54 2 62 6 V38 C54 34 46 42 38 38 S16 32 2 38 Z" />
        </clipPath>
      </defs>
      <g clipPath="url(#wave)">
        <rect x="0" y="0" width="64" height="15" fill="#FF9933" />
        <rect x="0" y="15" width="64" height="14" fill="#FFFFFF" />
        <rect x="0" y="29" width="64" height="15" fill="#138808" />
        <circle cx="32" cy="22" r="5" fill="none" stroke="#000080" strokeWidth="1.2" />
        <circle cx="32" cy="22" r="0.9" fill="#000080" />
      </g>
      <rect x="0" y="2" width="2" height="42" fill="#64748B" />
    </svg>
  );
}

export default function LoginFooter() {
  return (
    <footer className="relative flex flex-wrap items-center justify-center gap-x-10 gap-y-3 border-t border-sky-100 bg-white/60 px-6 py-4 text-sm text-slate-700 backdrop-blur">
      {items.map(({ icon: Icon, label }) => (
        <span key={label} className="flex items-center gap-2">
          <Icon size={18} className="text-brand" aria-hidden /> {label}
        </span>
      ))}
      <span className="flex items-center gap-2 lg:absolute lg:right-8">
        <Flag />
        <span className="text-xs font-medium text-brand-navy">Together for a Digital India</span>
      </span>
    </footer>
  );
}
