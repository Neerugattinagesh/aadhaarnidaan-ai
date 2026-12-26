import { AlertTriangle, ArrowUpRight, BarChart3, ClipboardList, MapPin, ShieldCheck, TrendingUp, Users, type LucideIcon } from 'lucide-react';
import { useHomeStats } from '@/data/homeStats';
import { fmtNumber } from '@/utils/format';
import { Link } from 'react-router-dom';
import GlobalSearch from '@/components/layout/GlobalSearch';
import Wordmark from './Wordmark';
import PredictionPanel from './PredictionPanel';
import MiniCards from './MiniCards';

export const FEATURES: { icon: LucideIcon; label: string; ring: string; color: string; text: string }[] = [
  { icon: BarChart3, label: 'Coverage Diagnosis', ring: 'border-orange-400', color: 'text-orange-500', text: 'Find where centres and services are thin, by state, district, sub-district and pincode.' },
  { icon: ShieldCheck, label: 'Risk Analysis', ring: 'border-green-600', color: 'text-green-700', text: 'Flag centres and areas with unusual activity or service strain for review.' },
  { icon: TrendingUp, label: 'Future Prediction', ring: 'border-blue-600', color: 'text-blue-700', text: 'Forecast enrolment and update demand so capacity can be planned ahead.' },
  { icon: MapPin, label: 'Geospatial Insights', ring: 'border-orange-500', color: 'text-orange-600', text: 'See every centre on a map and drill down from India to a single centre.' },
  { icon: ClipboardList, label: 'Policy Recommendations', ring: 'border-green-700', color: 'text-green-800', text: 'Turn findings into plain-language actions for decision makers.' },
];

const fade = 'linear-gradient(to right, transparent 0%, #000 14%), linear-gradient(to bottom, transparent 0%, #000 10%)';
const fadeTop = 'linear-gradient(to bottom, transparent 0%, #000 45%)';

export default function HomeHero() {
  const live = useHomeStats();
  return (
    <section className="relative isolate flex flex-col overflow-hidden bg-gradient-to-b from-[#BFDDF8] via-[#E4F1FC] to-[#F6FAFE]">
      {/* skyline, lake and tricolour wave along the bottom */}
      <img
        src="/assets/home-bottom.jpg"
        alt=""
        aria-hidden
        className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 hidden w-full lg:block"
        style={{ WebkitMaskImage: fadeTop, maskImage: fadeTop }}
      />

      {/* map, family and Aadhaar Seva Kendra artwork, with live chart panels on top */}
      <div
        className="relative order-last mx-auto mt-4 w-full max-w-[640px] lg:max-w-none lg:absolute lg:bottom-0 lg:right-0 lg:mt-0 lg:w-[47.4%]"
        style={{ containerType: 'inline-size', aspectRatio: '792 / 831' }}
      >
        <img
          src="/assets/home-right.png"
          alt="A family looks at a map of India beside an Aadhaar Seva Kendra"
          className="absolute inset-0 h-full w-full object-cover"
          style={{ WebkitMaskImage: fade, maskImage: fade, WebkitMaskComposite: 'source-in', maskComposite: 'intersect' }}
        />
        <div className="absolute left-[49%] top-[2%] h-[32%] w-[47%]">
          <PredictionPanel series={live?.series ?? []} />
        </div>
        <div className="absolute left-[44.4%] top-[35%] hidden h-[14.4%] w-[52%] sm:block">
          <MiniCards live={live} />
        </div>
      </div>

      <div className="mx-auto flex w-full max-w-[1500px] flex-col px-5 pt-8 lg:min-h-[49.7vw] lg:px-12 lg:pb-[13vw] lg:pt-8">
        <div className="max-w-[780px] lg:w-[50%] lg:min-w-[520px]">
          <div className="flex flex-wrap items-center gap-4 lg:flex-nowrap lg:gap-5">
            <img src="/assets/home-logo.png" alt="" className="h-[110px] w-[110px] object-contain sm:h-[150px] sm:w-[150px] lg:h-[9.6vw] lg:max-h-[170px] lg:w-[9.6vw] lg:max-w-[170px] lg:shrink-0" />
            <div>
              <h1>
                <Wordmark className="block text-[clamp(2.2rem,3.9vw,3.9rem)] whitespace-nowrap" />
              </h1>
              <p className="mt-2 text-[clamp(0.9rem,1.25vw,1.3rem)] font-medium tracking-wide text-slate-700">
                AI-Powered Aadhaar Service Intelligence Platform
              </p>
            </div>
          </div>

          <p className="mt-4 inline-flex flex-wrap items-center gap-x-3 gap-y-1 rounded-full bg-orange-100/80 px-6 py-2 text-[clamp(0.95rem,1.4vw,1.4rem)] font-semibold">
            <span className="text-[#E8590C]">Diagnose</span>
            <span className="text-[#E8590C]">•</span>
            <span className="text-[#0B2A66]">Predict</span>
            <span className="text-green-700">•</span>
            <span className="text-green-700">Explain</span>
            <span className="text-[#E8590C]">•</span>
            <span className="text-[#E8590C]">Recommend</span>
          </p>

          <p className="mt-4 max-w-md text-[clamp(0.95rem,1.2vw,1.2rem)] leading-snug text-[#0B2A66]">
            Data-Driven Insights for Better Aadhaar Services and Inclusive Governance
          </p>

          <div className="mt-5 max-w-lg">
            <GlobalSearch />
            <p className="mt-1.5 text-xs text-slate-600">Find any of 781 districts, a state or a pincode. You will be asked to log in to open it.</p>
            <div className="mt-3 flex flex-wrap gap-3">
              <Link to="/login" className="rounded-lg bg-[#0B2A66] px-5 py-2.5 text-sm font-semibold text-white shadow transition hover:bg-brand">Login to dashboard</Link>
              <a href="#insights" className="rounded-lg border border-[#0B2A66]/30 bg-white/80 px-5 py-2.5 text-sm font-semibold text-[#0B2A66] transition hover:bg-white">See what it shows</a>
            </div>
          </div>

          <ul className="mt-5 grid grid-cols-3 gap-y-5 sm:grid-cols-5">
            {FEATURES.map(({ icon: Icon, label, ring, color }) => (
              <li key={label} className="flex flex-col items-center gap-2 text-center sm:border-r sm:border-slate-300/70 sm:last:border-r-0">
                <a href="#insights" className="flex flex-col items-center gap-2">
                  <span className={`grid h-[clamp(3rem,5vw,5.2rem)] w-[clamp(3rem,5vw,5.2rem)] place-items-center rounded-full border-2 bg-white/70 ${ring} ${color}`}>
                    <Icon className="h-[45%] w-[45%]" aria-hidden />
                  </span>
                  <span className="max-w-[8.5rem] text-[clamp(0.72rem,1vw,0.95rem)] font-semibold leading-tight text-[#0B2A66]">{label}</span>
                </a>
              </li>
            ))}
          </ul>

          <ul className="mt-5 grid gap-3 sm:grid-cols-3">
            <StatCard icon={BarChart3} iconClass="text-green-600" title="Update demand, next month (forecast)" value={live?.demand ? `${live.demand.pct > 0 ? '+' : ''}${live.demand.pct.toFixed(0)}%` : '…'} valueClass={live?.demand && live.demand.pct < 0 ? 'text-red-600' : 'text-green-600'} caption={live?.demand ? `vs last 3 months, ${fmtNumber(live.demand.districts)} districts (excl. TN, UP)` : 'Loading'} arrow={!!live?.demand && live.demand.pct > 0} />
            <StatCard icon={AlertTriangle} iconClass="text-red-600" title="High-priority districts" value={live ? fmtNumber(live.priority.n) : '…'} valueClass="text-red-600" caption={live ? `${live.priority.critical} critical + ${live.priority.high} high, of ${live.priority.ranked} ranked` : 'Loading'} />
            <StatCard icon={Users} iconClass="text-[#0B2A66]" title="New-enrolment review queue" value={live ? fmtNumber(live.review.n) : '…'} valueClass="text-[#0B2A66]" caption={live ? `districts to review, ${live.review.watch} more on watch` : 'Loading'} />
          </ul>
          <p className="mt-2 text-[11px] text-slate-500">{live ? `Computed from the built district data (complete months to ${live.builtMonth}). Forecasts and the review queue are signals for a person to check, not findings.` : ' '}</p>

        </div>
      </div>
    </section>
  );
}

function StatCard({ icon: Icon, iconClass, title, value, valueClass, caption, arrow }: {
  icon: LucideIcon; iconClass: string; title: string; value: string; valueClass: string; caption: string; arrow?: boolean;
}) {
  return (
    <li className="rounded-xl border border-white/70 bg-white/85 p-4 shadow-sm backdrop-blur">
      <div className="flex items-start gap-3">
        <Icon className={`mt-0.5 h-7 w-7 shrink-0 ${iconClass}`} aria-hidden />
        <p className="text-[13px] leading-tight text-slate-700">{title}</p>
      </div>
      <p className={`mt-1 flex items-center gap-2 text-3xl font-bold ${valueClass}`}>
        {value}
        {arrow && <ArrowUpRight className="h-6 w-6" aria-hidden />}
      </p>
      <p className="text-xs text-slate-500">{caption}</p>
    </li>
  );
}
