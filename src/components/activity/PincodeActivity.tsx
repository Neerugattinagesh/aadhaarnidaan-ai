import { AlertTriangle, Fingerprint, Scale } from 'lucide-react';
import Panel from '@/components/ui/Panel';
import StatCard from '@/components/ui/StatCard';
import Loading from '@/components/ui/Loading';
import MonthlyChart from './MonthlyChart';
import ActivityNotes from './ActivityNotes';
import ActivityMissing from './ActivityMissing';
import { FLAG_TEXT, pinLoad } from '@/data/activity';
import { useActivityManifest, useActivityState } from '@/hooks/useData';
import type { Centre } from '@/types';
import { fmtNumber } from '@/utils/format';

interface Props {
  code: string;
  pin: string;
  /** All centres listed in this pincode. */
  centres: Centre[];
  /** Set on a centre page: wording changes to make clear the figure is shared with the other centres in the pincode. */
  forCentre?: boolean;
}

export default function PincodeActivity({ code, pin, centres, forCentre = false }: Props) {
  const mf = useActivityManifest();
  const st = useActivityState(code);
  if (mf.loading || st.loading) return <Loading label="Loading update activity" />;
  if (mf.error || st.error || !mf.data || !st.data) return <ActivityMissing />;

  const m = mf.data;
  const rec = st.data.pincodes.find((p) => p.pin === pin);
  if (!rec) {
    return (
      <Panel title={`Update activity, ${m.year}`}>
        <p className="text-sm text-slate-600">No update activity is recorded for pincode {pin} in the source files.</p>
      </Panel>
    );
  }
  const l = pinLoad(rec, centres, m.highLoadThresholdPerCentre);
  const others = centres.length - 1;

  return (
    <section aria-label="Update activity" className="mb-6 space-y-4">
      <div>
        <h2 className="text-lg font-semibold">{forCentre ? 'Estimated load on this centre' : 'Update activity'}, {m.year}</h2>
        <p className="text-sm text-slate-500">
          {forCentre
            ? `Counts are for pincode ${pin}, shared evenly with ${others === 0 ? 'no other listed centre' : `${others} other listed centre${others === 1 ? '' : 's'}`}. They are not this centre\u2019s own transactions.`
            : `Counts are for the whole pincode across its ${centres.length} listed centre${centres.length === 1 ? '' : 's'}.`}
        </p>
      </div>
      {l.flag && (
        <div role="note" className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden />
          {FLAG_TEXT[l.flag]}.
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard icon={Fingerprint} label="Total updates" value={fmtNumber(l.total)} hint={`Biometric ${fmtNumber(l.biometric)} · demographic ${fmtNumber(l.demographic)}`} tone="blue" />
        <StatCard icon={Scale} label={forCentre ? 'Estimated updates for this centre' : 'Estimated updates per centre'} value={l.perCentre === null ? '–' : fmtNumber(l.perCentre)} hint="Even split; estimate" tone="green" />
        <StatCard icon={Scale} label="National high-load line" value={fmtNumber(m.highLoadThresholdPerCentre)} hint="Top 5% of pincodes per centre" tone="orange" />
      </div>
      <Panel title="Updates by month" subtitle="Pincode total">
        <MonthlyChart months={m.months} biometric={rec.mb} demographic={rec.md} label={`Monthly updates, pincode ${pin}`} />
      </Panel>
      <ActivityNotes m={m} perCentre />
    </section>
  );
}
