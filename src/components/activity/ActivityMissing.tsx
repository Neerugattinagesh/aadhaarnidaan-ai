import { Hourglass } from 'lucide-react';

/** Shown when public/data/activity has not been built yet. */
export default function ActivityMissing() {
  return (
    <div className="flex items-start gap-3 rounded-2xl border-2 border-dashed border-sky-200 bg-white/60 p-5">
      <Hourglass className="mt-0.5 shrink-0 text-brand" size={20} aria-hidden />
      <div>
        <h2 className="text-sm font-semibold">Update activity: not loaded</h2>
        <p className="mt-1 text-sm text-slate-600">
          Run <code className="rounded bg-sky-50 px-1">npm run activity</code> with the aggregated biometric and demographic CSVs in
          data/raw to show update counts here.
        </p>
      </div>
    </div>
  );
}
