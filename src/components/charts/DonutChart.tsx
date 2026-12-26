import { Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import type { Mix } from '@/types';
import { fmtNumber } from '@/utils/format';

const PALETTE = ['#0B4F9C', '#12B5FF', '#22A06B', '#F28C28', '#8B5CF6', '#E11D48', '#94A3B8'];

interface Props {
  data: Mix[];
  label: string;
  colorFor?: (name: string) => string;
}

export default function DonutChart({ data, label, colorFor }: Props) {
  const total = data.reduce((a, d) => a + d.value, 0);
  return (
    <div className="h-72" role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius={52} outerRadius={82} paddingAngle={2}>
            {data.map((d, i) => (
              <Cell key={d.name} fill={colorFor && d.name !== 'Other' ? colorFor(d.name) : PALETTE[i % PALETTE.length]} />
            ))}
          </Pie>
          <Tooltip formatter={(v: number, n: string) => [`${fmtNumber(v)} (${Math.round((v / total) * 100)}%)`, n]} />
          <Legend wrapperStyle={{ fontSize: 11 }} />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}
