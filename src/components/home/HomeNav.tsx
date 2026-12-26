import { useState } from 'react';
import { Link } from 'react-router-dom';
import { LayoutDashboard, Lock, Menu, X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import Wordmark from './Wordmark';

const LINKS = [
  { label: 'Home', to: '/' },
  { label: 'About', href: '#about' },
  { label: 'Insights', href: '#insights' },
  { label: 'Dashboard', to: '/diagnosis' },
  { label: 'Contact', href: '#contact' },
];

export default function HomeNav() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);

  const linkClass = 'text-[15px] font-medium text-[#0B2A66] transition hover:text-brand';

  return (
    <header className="sticky top-0 z-40 border-b border-sky-100 bg-white/90 backdrop-blur">
      <div className="mx-auto flex h-[72px] max-w-[1600px] items-center justify-between gap-4 px-4 lg:px-10">
        <Link to="/" className="flex items-center gap-3" aria-label="AadhaarNidaan AI home">
          <img src="/assets/home-logo.png" alt="" className="h-10 w-10 shrink-0 object-contain sm:h-12 sm:w-12" />
          <span className="leading-tight">
            <Wordmark className="block whitespace-nowrap text-[1.05rem] sm:text-2xl" />
            <span className="hidden text-[11px] text-slate-600 sm:block">AI-Powered Aadhaar Service Intelligence Platform</span>
          </span>
        </Link>

        <nav aria-label="Main" className="hidden items-center gap-8 xl:flex">
          {LINKS.map((l, i) =>
            l.to ? (
              <Link
                key={l.label}
                to={l.to}
                className={`${linkClass} ${i === 0 ? 'border-b-2 border-brand pb-1 text-brand' : ''}`}
              >
                {l.label}
              </Link>
            ) : (
              <a key={l.label} href={l.href} className={linkClass}>
                {l.label}
              </a>
            ),
          )}
        </nav>

        <div className="flex items-center gap-4">
          <Link
            to={user ? '/diagnosis' : '/login'}
            className="flex items-center gap-2 rounded-lg bg-[#0B2A66] px-3 py-2.5 sm:px-5 text-sm font-semibold text-white shadow transition hover:bg-brand"
          >
            {user ? <LayoutDashboard size={16} aria-hidden /> : <Lock size={16} aria-hidden />}
            {user ? 'Dashboard' : 'Login'}
          </Link>

          <div className="hidden items-center gap-3 2xl:flex">
            <img src="/assets/emblem.png" alt="Emblem of India" className="h-12 w-auto mix-blend-multiply" />
            <p className="text-xs leading-snug text-slate-700">
              <span className="font-semibold">Government of India</span>
              <br />
              Unique Identification Authority of India
              <br />
              भारतीय विशिष्ट पहचान प्राधिकरण
            </p>
          </div>

          <button className="xl:hidden" onClick={() => setOpen((v) => !v)} aria-label="Toggle menu" aria-expanded={open}>
            {open ? <X size={24} /> : <Menu size={24} />}
          </button>
        </div>
      </div>

      {open && (
        <nav aria-label="Mobile" className="border-t border-sky-100 bg-white px-4 py-3 xl:hidden">
          {LINKS.map((l) =>
            l.to ? (
              <Link key={l.label} to={l.to} onClick={() => setOpen(false)} className={`block py-2.5 ${linkClass}`}>
                {l.label}
              </Link>
            ) : (
              <a key={l.label} href={l.href} onClick={() => setOpen(false)} className={`block py-2.5 ${linkClass}`}>
                {l.label}
              </a>
            ),
          )}
        </nav>
      )}
    </header>
  );
}
