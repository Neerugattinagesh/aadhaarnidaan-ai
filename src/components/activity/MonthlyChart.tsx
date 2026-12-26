import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fmtNumber } from '@/utils/format';

interface Props {
  months: string[];
  biometric: number[];
  demographic: number[];
  label: string;
  height?: number;
}

/** Stacked monthly bars. Months with no data in the source are drawn empty, and the panel says why. */
export default function MonthlyChart({ months, biometric, demographic, label, height = 240 }: Props) {
  const data = months.map((m, i) => ({ month: m, Biometric: biometric[i] ?? 0, Demographic: demographic[i] ?? 0 }));
  return (
    <div style={{ height }} role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E2EEF9" vertical={false} />
          <XAxis dataKey="month" tick={{ fontSize: 11 }} />
          <YAxis tick={{ fontSize: 11 }} tickFormatter={(v: number) => (v >= 1e6 ? `${v / 1e6}M` : v >= 1e3 ? `${v / 1e3}k` : String(v))} width={44} />
          <Tooltip formatter={(v: number) => fmtNumber(v)} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="Biometric" stackId="a" fill="#0B66C3" />
          <Bar dataKey="Demographic" stackId="a" fill="#F28C28" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
