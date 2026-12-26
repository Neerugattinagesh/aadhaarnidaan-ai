import { Link } from 'react-router-dom';
import { Mail } from 'lucide-react';
import { CONTACT_EMAIL } from '@/data/homeStats';
import { FEATURES } from './HomeHero';
import Wordmark from './Wordmark';

export function Insights() {
  return (
    <section id="insights" className="scroll-mt-20 bg-white px-5 py-16 lg:px-12">
      <div className="mx-auto max-w-[1200px]">
        <h2 className="text-center text-3xl font-bold text-[#0B2A66]">What AadhaarNidaan AI does</h2>
        <p className="mx-auto mt-2 max-w-2xl text-center text-slate-600">
          Five capabilities that take a team from raw centre data to a decision it can defend.
        </p>
        <ul className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-5">
          {FEATURES.map(({ icon: Icon, label, ring, color, text }) => (
            <li key={label} className="rounded-2xl border border-sky-100 bg-gradient-to-b from-sky-50 to-white p-5 text-center shadow-sm">
              <span className={`mx-auto grid h-16 w-16 place-items-center rounded-full border-2 bg-white ${ring} ${color}`}>
                <Icon size={28} aria-hidden />
              </span>
              <h3 className="mt-4 font-semibold text-[#0B2A66]">{label}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{text}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function About() {
  return (
    <section id="about" className="scroll-mt-20 bg-[#EEF6FD] px-5 py-16 lg:px-12">
      <div className="mx-auto grid max-w-[1200px] items-center gap-10 lg:grid-cols-[1.2fr_1fr]">
        <div>
          <h2 className="text-3xl font-bold text-[#0B2A66]">About the platform</h2>
          <p className="mt-4 leading-relaxed text-slate-700">
            AadhaarNidaan AI brings Aadhaar service centre data onto one map and one set of dashboards. Start at the national view and
            move down through state, district, sub-district and pincode to an individual centre, with a plain-language summary of what
            the data shows at each level.
          </p>
          <p className="mt-3 leading-relaxed text-slate-700">
            The aim is better public services and clearer accountability: knowing where residents have to travel too far, where
            centres are overloaded, and where a policy change would help most.
          </p>
          <Link to="/login" className="mt-6 inline-block rounded-xl bg-[#0B2A66] px-6 py-3 text-sm font-semibold text-white transition hover:bg-brand">
            Open the dashboards
          </Link>
        </div>
        <ul className="grid grid-cols-2 gap-4 text-center">
          {['National', 'State', 'District', 'Pincode & Centre'].map((t) => (
            <li key={t} className="rounded-2xl border border-sky-100 bg-white p-6 text-sm font-semibold text-[#0B2A66] shadow-sm">
              {t}
              <span className="mt-1 block text-xs font-normal text-slate-500">dashboard</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function HomeFooter() {
  return (
    <footer id="contact" className="scroll-mt-20 bg-[#0B2A66] px-5 py-12 text-sky-100 lg:px-12">
      <div className="mx-auto flex max-w-[1200px] flex-wrap items-start justify-between gap-8">
        <div className="max-w-md">
          <Wordmark className="text-2xl [&_span]:!text-white" />
          <p className="mt-3 text-sm">Diagnose. Predict. Explain. Recommend.</p>
          <p className="mt-4 text-xs text-sky-200/80">
            Prototype project. This is not an official UIDAI or Government of India website unless it has been authorised as one.
            The Emblem of India and Aadhaar branding are legally protected.
          </p>
        </div>
        <div>
          <h2 className="font-semibold text-white">Contact</h2>
          <a href={`mailto:${CONTACT_EMAIL}`} className="mt-2 flex items-center gap-2 text-sm hover:text-white">
            <Mail size={16} aria-hidden /> {CONTACT_EMAIL}
          </a>
        </div>
      </div>
    </footer>
  );
}
