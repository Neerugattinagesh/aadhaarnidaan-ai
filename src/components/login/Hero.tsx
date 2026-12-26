import { BarChart3, ClipboardCheck, MapPin, ShieldCheck, Users } from 'lucide-react';

const chips = [
  { icon: MapPin, label: 'Geospatial Insights', color: 'text-brand', bg: 'bg-sky-100' },
  { icon: BarChart3, label: 'Evidence-Based Analysis', color: 'text-brand-green', bg: 'bg-emerald-100' },
  { icon: Users, label: 'Better Public Services', color: 'text-brand-orange', bg: 'bg-orange-100' },
];

const badges = [
  { icon: ShieldCheck, label: 'Data Privacy' },
  { icon: ClipboardCheck, label: 'Audit Ready' },
  { icon: Users, label: 'Citizen Centric' },
];

export default function Hero() {
  return (
    <section className="flex flex-col justify-center" aria-labelledby="hero-title">
      <h1 id="hero-title" className="max-w-xl text-4xl font-bold leading-tight text-brand-navy lg:text-5xl">
        Smarter Insights for a <span className="text-brand">Stronger Aadhaar Ecosystem</span>
      </h1>
      <p className="mt-4 max-w-lg text-base text-slate-700">
        Nidaan AI helps diagnose coverage gaps, predict risks and provide data-driven solutions for better public
        services.
      </p>

      <ul className="mt-6 flex flex-wrap gap-6">
        {chips.map(({ icon: Icon, label, color, bg }) => (
          <li key={label} className="flex items-center gap-3">
            <span className={`grid h-11 w-11 place-items-center rounded-xl ${bg} ${color}`}>
              <Icon size={22} aria-hidden />
            </span>
            <span className="max-w-[7rem] text-sm font-medium leading-tight text-brand-navy">{label}</span>
          </li>
        ))}
      </ul>

      {/* Map and floating glass cards */}
      <div className="relative mt-4 hidden h-[280px] md:block xl:h-[300px]">
        <img
          src="/assets/india-map.png"
          alt="Network map of India with highlighted service hotspots"
          className="h-full w-auto animate-float drop-shadow-[0_10px_25px_rgba(18,181,255,0.45)]"
        />

        <div className="absolute left-[44%] top-[14%] w-52 rounded-2xl border border-white/70 bg-white/70 p-3 shadow-glass backdrop-blur">
          <p className="text-xs font-medium text-slate-600">Activity Trend</p>
          <svg viewBox="0 0 160 50" className="mt-1 h-12 w-full" aria-hidden>
            <polyline
              fill="none"
              stroke="#0B4F9C"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              points="4,40 24,32 44,36 64,22 84,26 104,14 124,18 156,6"
            />
            {[
              [4, 40],
              [44, 36],
              [84, 26],
              [124, 18],
              [156, 6],
            ].map(([x, y]) => (
              <circle key={`${x}-${y}`} cx={x} cy={y} r="3" fill="#12B5FF" />
            ))}
          </svg>
        </div>

        <div className="absolute left-[52%] top-[58%] flex items-center gap-3 rounded-2xl border border-white/70 bg-white/70 px-4 py-3 shadow-glass backdrop-blur">
          <span className="grid h-10 w-10 place-items-center rounded-full bg-sky-100 text-brand">
            <MapPin size={20} aria-hidden />
          </span>
          <div>
            <p className="text-xs text-slate-600">Centres</p>
            <p className="text-2xl font-bold leading-none text-brand-navy">6.7K</p>
          </div>
        </div>
      </div>

      <ul className="mt-4 flex flex-wrap gap-6 text-sm text-slate-700">
        {badges.map(({ icon: Icon, label }) => (
          <li key={label} className="flex items-center gap-2">
            <Icon size={18} className="text-brand" aria-hidden /> {label}
          </li>
        ))}
      </ul>
    </section>
  );
}
