import { CheckCircle2 } from 'lucide-react';
import Panel from './Panel';

export default function FindingsPanel({ items, title = 'What the data shows' }: { items: string[]; title?: string }) {
  if (items.length === 0) return null;
  return (
    <Panel title={title} subtitle="Worked out from the centre list only. Counts are only as complete as the source file.">
      <ul className="space-y-2.5">
        {items.map((t) => (
          <li key={t} className="flex items-start gap-3 text-sm leading-relaxed text-slate-700">
            <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-brand" aria-hidden />
            {t}
          </li>
        ))}
      </ul>
    </Panel>
  );
}
