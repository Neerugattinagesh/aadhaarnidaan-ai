import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, Home, Mailbox, MapPin, Search, X } from 'lucide-react';
import { diagnosisApi } from '@/services/diagnosisApi';
import { searchAll, searchVillages, type Hit } from '@/services/searchIndex';
import type { IndexRow } from '@/types/diagnosis';

const ICON = { state: Building2, district: MapPin, pin: Mailbox, village: Home } as const;
const GROUP = { state: 'States', district: 'Districts', pin: 'Pincodes', village: 'Villages (camp check)' } as const;

/** One box for any state, district or pincode. Handles typos and "district state" in any order. */
export default function GlobalSearch({ className = '' }: { className?: string }) {
  const nav = useNavigate();
  const [q, setQ] = useState(''); const [open, setOpen] = useState(false); const [active, setActive] = useState(0);
  const [idx, setIdx] = useState<IndexRow[]>([]); const [pins, setPins] = useState<Record<string, string> | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { diagnosisApi.index().then(setIdx).catch(() => undefined); }, []);
  useEffect(() => { if (/^\d{3,6}$/.test(q.trim()) && !pins) diagnosisApi.pinIndex().then(setPins).catch(() => undefined); }, [q, pins]);
  useEffect(() => { const h = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); }; document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h); }, []);
  const [vill, setVill] = useState<Hit[]>([]);
  useEffect(() => {
    let live = true; setVill([]);
    const t = setTimeout(() => { searchVillages(q, 6).then((h) => live && setVill(h)).catch(() => undefined); }, 200);
    return () => { live = false; clearTimeout(t); };
  }, [q]);
  const results = useMemo(() => [...searchAll(q, idx, pins, 10), ...vill], [q, idx, pins, vill]);
  useEffect(() => setActive(0), [q]);
  const go = (to: string) => { setOpen(false); setQ(''); nav(to); };
  const loading = idx.length === 0;
  return (
    <div ref={box} className={`relative w-full max-w-xl ${className}`}>
      <label className="flex h-11 items-center gap-2 rounded-full border border-sky-100 bg-white px-4 shadow-sm focus-within:ring-2 focus-within:ring-brand-cyan/40">
        <Search size={17} className="text-slate-400" aria-hidden />
        <input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            if (e.key === 'Enter' && results[active]) go(results[active].to);
            if (e.key === 'Escape') setOpen(false);
          }}
          placeholder="Search state, district, pincode or village…" aria-label="Search state, district, pincode or village" role="combobox" aria-expanded={open} aria-controls="global-search-list"
          className="w-full bg-transparent text-sm outline-none placeholder:text-slate-400" />
        {q && <button type="button" onClick={() => { setQ(''); setOpen(false); }} aria-label="Clear search" className="text-slate-400 hover:text-slate-600"><X size={16} /></button>}
      </label>
      {open && q.trim().length >= 2 && (
        <ul id="global-search-list" role="listbox" className="absolute left-0 right-0 top-12 z-50 max-h-[26rem] overflow-y-auto rounded-2xl border border-sky-100 bg-white py-1 shadow-xl">
          {loading && <li className="px-4 py-3 text-sm text-slate-500">Loading the district list…</li>}
          {!loading && results.length === 0 && <li className="px-4 py-3 text-sm text-slate-500">No state, district, pincode or village matches “{q.trim()}”. Check the spelling, or try a PIN code.</li>}
          {results.map((r, i) => {
            const Icon = ICON[r.kind]; const first = i === 0 || results[i - 1].kind !== r.kind;
            return (
              <li key={r.kind + r.to} role="option" aria-selected={i === active}>
                {first && <p className="px-4 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">{GROUP[r.kind]}</p>}
                <button onMouseEnter={() => setActive(i)} onClick={() => go(r.to)} className={`flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm ${i === active ? 'bg-sky-50' : ''}`}>
                  <Icon size={16} className={r.kind === 'state' ? 'text-orange-500' : r.kind === 'pin' ? 'text-brand' : r.kind === 'village' ? 'text-emerald-600' : 'text-brand-teal'} aria-hidden />
                  <span className="font-medium">{r.label}</span><span className="text-xs text-slate-500">{r.sub}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
