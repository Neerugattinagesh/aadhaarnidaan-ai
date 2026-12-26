import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Mix } from '@/types';
import { fmtNumber } from '@/utils/format';

interface Props {
  data: Mix[];
  label: string;
  color?: string;
  unit?: string;
  onSelect?: (name: string) => void;
}

/** Horizontal bar chart. Height grows with the number of bars. */
export default function BarList({ data, label, color = '#0B66C3', unit = 'centres', onSelect }: Props) {
  return (
    <div style={{ height: Math.max(180, data.length * 30 + 40) }} role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 24, left: 4, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E2EEF9" horizontal={false} />
          <XAxis type="number" tick={{ fontSize: 11 }} allowDecimals={false} />
          <YAxis
            type="category"
            dataKey="name"
            width={120}
            interval={0}
            tick={{ fontSize: 11 }}
            tickFormatter={(v: string) => (v.length > 18 ? `${v.slice(0, 17)}…` : v)}
          />
          <Tooltip formatter={(v: number) => [`${fmtNumber(v)} ${unit}`, '']} separator="" />
          <Bar
            dataKey="value"
            fill={color}
            radius={[0, 6, 6, 0]}
            cursor={onSelect ? 'pointer' : undefined}
            onClick={onSelect ? (d: { name?: string }) => d.name && onSelect(d.name) : undefined}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
