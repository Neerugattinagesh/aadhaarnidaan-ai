import { AlertTriangle, BarChart3, Users } from 'lucide-react';
import type { HomeLive } from '@/data/homeStats';
import { fmtNumber } from '@/utils/format';

const card = 'flex flex-1 flex-col rounded-[1.4cqw] border border-white/70 bg-white/80 p-[1.4cqw] shadow-[0_8px_24px_rgba(11,79,156,0.18)] backdrop-blur';
const title = 'text-[1.9cqw] font-medium leading-tight text-[#0B2A66]';
const num = 'text-[2.6cqw] font-semibold leading-none';

/** Small panels over the artwork, drawn from the built district data. */
export default function MiniCards({ live }: { live: HomeLive | null }) {
  const s = live?.series ?? []; const max = Math.max(1, ...s.map((x) => x.total)); const min = Math.min(...s.map((x) => x.total), max);
  const pts = s.map((x, i) => `${2 + (i * 96) / Math.max(1, s.length - 1)},${36 - ((x.total - min) / Math.max(1, max - min)) * 30}`).join(' ');
  const p = live?.priority; const r = live?.review;
  return (
    <div className="flex h-full w-full gap-[1.5cqw]" aria-label="Summary from the district data">
      <div className={card}>
        <div className="flex items-center gap-[1cqw]"><BarChart3 className="h-[3.4cqw] w-[3.4cqw] text-[#138808]" aria-hidden /><span className={title}>Update trend</span></div>
        <svg viewBox="0 0 100 40" className="mt-auto h-[55%] w-full" aria-hidden>{pts && <polyline points={pts} fill="none" stroke="#22A06B" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />}</svg>
      </div>
      <div className={card}>
        <div className="flex items-center gap-[1cqw]"><AlertTriangle className="h-[3.4cqw] w-[3.4cqw] text-red-600" aria-hidden /><span className={title}>Critical + high</span></div>
        <p className={`${num} mt-auto text-red-600`}>{p ? fmtNumber(p.n) : '…'}</p><p className="text-[1.6cqw] text-slate-500">{p ? `of ${p.ranked} ranked districts` : ''}</p>
      </div>
      <div className={card}>
        <div className="flex items-center gap-[1cqw]"><Users className="h-[3.4cqw] w-[3.4cqw] text-[#0B2A66]" aria-hidden /><span className={title}>Enrolment review</span></div>
        <p className={`${num} mt-auto text-[#0B2A66]`}>{r ? fmtNumber(r.n) : '…'}</p><p className="text-[1.6cqw] text-slate-500">{r ? `districts, +${r.watch} on watch` : ''}</p>
      </div>
    </div>
  );
}
