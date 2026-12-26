import { Info } from 'lucide-react';
import type { ActivityManifest } from '@/types';

/** The caveats that must travel with every activity figure. */
export default function ActivityNotes({ m, perCentre = false }: { m: ActivityManifest; perCentre?: boolean }) {
  const empty = m.quality.emptyMonths;
  const gaps = m.quality.statesWithMissingSourceData;
  const notes = [
    `Counts are biometric and demographic updates in ${m.year}, from pincode-level files. They are not enrolments, waiting times or rejections.`,
    perCentre && 'The source has no per-centre figures. A centre\u2019s number is its pincode total divided evenly by the listed centres there, so treat it as an estimate of load.',
    (empty.biometric.length > 0 || empty.demographic.length > 0) &&
      `Months with no data in the source: biometric ${empty.biometric.join(', ') || 'none'}; demographic ${empty.demographic.join(', ') || 'none'}. These are gaps, not zero demand.`,
    gaps.length > 0 && `Source rows are almost entirely missing for ${gaps.map((g) => `${g.name} (${g.missing})`).join(' and ')}, so totals for those states are partial.`,
  ].filter(Boolean) as string[];
  return (
    <div className="flex items-start gap-3 rounded-xl border border-sky-100 bg-sky-50/60 p-4 text-sm text-slate-600">
      <Info size={18} className="mt-0.5 shrink-0 text-brand" aria-hidden />
      <ul className="list-disc space-y-1 pl-4">
        {notes.map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ul>
    </div>
  );
}
