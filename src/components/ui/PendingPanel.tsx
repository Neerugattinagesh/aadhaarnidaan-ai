import { Hourglass } from 'lucide-react';

/** Shown where a view needs transaction data we do not have yet, so nothing is invented. */
export default function PendingPanel({ what = 'Demand, waiting time, rejection rate, anomaly flags and forecasts' }: { what?: string }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl border-2 border-dashed border-sky-200 bg-white/60 p-5">
      <Hourglass className="mt-0.5 shrink-0 text-brand" size={20} aria-hidden />
      <div>
        <h2 className="text-sm font-semibold">Service performance: awaiting transaction data</h2>
        <p className="mt-1 text-sm text-slate-600">
          {what} need enrolment and update transaction records per centre. The centre list alone cannot show them, so they are not
          displayed rather than guessed.
        </p>
      </div>
    </div>
  );
}
