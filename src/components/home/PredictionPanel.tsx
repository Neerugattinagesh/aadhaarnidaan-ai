import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { TrendingUp } from 'lucide-react';
import { monthLabel } from '@/components/diagnosis/bits';

export default function PredictionPanel({ series }: { series: { month: string; total: number }[] }) {
  const data = series.map((r) => ({ month: monthLabel(r.month).slice(0, 3), v: Math.round(r.total / 1e5) / 10 }));
  return (
    <div
      className="h-full w-full rounded-[2.2cqw] border border-white/70 bg-gradient-to-br from-[#2B78D4] via-[#3F94E4] to-[#79C4F5] p-[2.4cqw] shadow-[0_20px_50px_rgba(11,79,156,0.35)]"
      style={{ transform: 'perspective(1100px) rotateY(-9deg) rotateZ(-2.5deg)', transformOrigin: 'left center' }}
      role="img"
      aria-label="Chart: India monthly Aadhaar updates, last seven complete months, in millions"
    >
      <div className="flex items-center gap-[1.6cqw]">
        <span className="grid h-[5cqw] w-[5cqw] place-items-center rounded-[1cqw] border border-white/60 bg-[#1E5FB8]/80 text-white">
          <TrendingUp className="h-[3cqw] w-[3cqw]" aria-hidden />
        </span>
        <span className="rounded-[1cqw] bg-white/15 px-[2cqw] py-[0.8cqw] text-[3.2cqw] font-semibold leading-none text-white">
          Monthly updates, India (M)
        </span>
      </div>
      <div className="mt-[1cqw] h-[calc(100%-7cqw)]">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 14, left: 14, bottom: 0 }}>
            <defs>
              <linearGradient id="homeBar" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#E8F6FF" stopOpacity={0.95} />
                <stop offset="100%" stopColor="#9FD3F7" stopOpacity={0.75} />
              </linearGradient>
            </defs>
            <XAxis dataKey="month" interval={0} axisLine={false} tickLine={false} tick={{ fill: '#fff', fontSize: 10 }} />
            <YAxis hide domain={[0, 'dataMax']} />
            <Tooltip formatter={(x: any) => `${x} M`} labelStyle={{ color: '#0B2A66' }} />
            <Bar dataKey="v" fill="url(#homeBar)" radius={[3, 3, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
