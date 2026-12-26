import { Link } from 'react-router-dom';

export default function LoginHeader() {
  return (
    <header className="flex flex-wrap items-center justify-between gap-4 px-6 py-2 lg:px-12">
      <Link to="/" aria-label="Back to home">
        <img src="/assets/logo.png" alt="AadhaarNidaan AI" className="h-20 w-auto mix-blend-multiply" />
      </Link>

      <div className="order-3 w-full text-center lg:order-none lg:w-auto">
        <h2 className="text-sm font-bold text-brand-navy sm:text-base lg:text-lg">
          AI-Powered Aadhaar Service Intelligence &amp; Public Accountability Platform
        </h2>
        <p className="mt-1 text-xs text-slate-600">
          Geospatial Insights <span className="mx-2 text-slate-300">|</span> Evidence-Based Analysis{' '}
          <span className="mx-2 text-slate-300">|</span> Better Public Services
        </p>
      </div>

      <div className="flex items-center gap-3">
        <img src="/assets/emblem.png" alt="Emblem of India" className="h-12 w-auto mix-blend-multiply" />
        <p className="hidden max-w-[11rem] text-xs leading-snug text-slate-600 sm:block">
          <span className="font-semibold text-brand-navy">Government of India</span>
          <br />
          Digital Public Infrastructure for Citizen-Centric Services
        </p>
      </div>
    </header>
  );
}
