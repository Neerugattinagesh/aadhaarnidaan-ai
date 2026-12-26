import { AlertTriangle, Fingerprint, MapPinOff, Scale } from 'lucide-react';
import { Link } from 'react-router-dom';
import Panel from '@/components/ui/Panel';
import StatCard from '@/components/ui/StatCard';
import Table from '@/components/ui/Table';
import Loading from '@/components/ui/Loading';
import MonthlyChart from './MonthlyChart';
import ActivityNotes from './ActivityNotes';
import ActivityMissing from './ActivityMissing';
import { FLAG_TEXT, groupByPin, pinLoad, sum } from '@/data/activity';
import { useActivityManifest, useActivityState } from '@/hooks/useData';
import type { Centre } from '@/types';
import { fmtNumber } from '@/utils/format';
import { paths } from '@/utils/routes';

export default function StateActivity({ code, centres }: { code: string; centres: Centre[] }) {
  const mf = useActivityManifest();
  const st = useActivityState(code);
  if (mf.loading || st.loading) return <Loading label="Loading update activity" />;
  if (mf.error || st.error || !mf.data || !st.data) return <ActivityMissing />;

  const m = mf.data;
  const sum_ = m.states.find((s) => s.code === code);
  const byPin = groupByPin(centres);
  const loads = st.data.pincodes.map((r) => pinLoad(r, byPin.get(r.pin) ?? [], m.highLoadThresholdPerCentre));
  const busiest = loads.filter((l) => l.perCentre !== null).sort((a, b) => (b.perCentre ?? 0) - (a.perCentre ?? 0)).slice(0, 10);
  const uncovered = loads.filter((l) => l.flag === 'no-centre').sort((a, b) => b.total - a.total).slice(0, 10);
  const months = m.months.map((_, i) => i);
  const mb = months.map((i) => sum(st.data!.pincodes.map((p) => p.mb[i])));
  const md = months.map((i) => sum(st.data!.pincodes.map((p) => p.md[i])));
  const partial = sum_ && (sum_.biometricMissing || sum_.demographicMissing);
  const total = (sum_?.biometric ?? 0) + (sum_?.demographic ?? 0);

  return (
    <section aria-label="Update activity" className="mb-6 space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Update activity, {m.year}</h2>
        <p className="text-sm text-slate-500">By pincode, joined to the listed centres. Not available by district.</p>
      </div>
      {partial && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden />
          The {sum_?.biometricMissing ? 'biometric' : 'demographic'} source file has almost no rows for this state, so totals here are partial and should not be compared with other states.
        </div>
      )}
      {sum_ && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard icon={Fingerprint} label="Total updates" value={fmtNumber(total)} hint={`Biometric ${fmtNumber(sum_.biometric)} · demographic ${fmtNumber(sum_.demographic)}`} tone="blue" />
          <StatCard icon={Scale} label="Updates per listed centre" value={fmtNumber(sum_.updatesPerCentre)} hint="Estimate" tone="green" />
          <StatCard icon={MapPinOff} label="Pincodes with updates, no listed centre" value={fmtNumber(sum_.pincodesWithoutCentre)} hint={`${sum_.shareOfVolumeWithoutCentre}% of ${fmtNumber(total)} updates`} tone="red" />
          <StatCard
            icon={AlertTriangle}
            label="Biometric updates, no enrolment centre"
            value={fmtNumber(sum_.pincodesBiometricDemandButNoEnrolmentCentre)}
            hint="Pincodes with only demographic-only centres"
            tone="orange"
          />
        </div>
      )}
      <div className="grid gap-6 xl:grid-cols-5">
        <Panel title="Updates by month" className="xl:col-span-2">
          <MonthlyChart months={m.months} biometric={mb} demographic={md} label={`Monthly updates, ${st.data.name}`} />
        </Panel>
        <Panel title="Highest estimated load per centre" subtitle="Pincodes with a listed centre. Per-centre figures are even-split estimates." className="xl:col-span-3">
          <Table
            maxHeight={300}
            rows={busiest}
            rowKey={(l) => l.pin}
            columns={[
              { header: 'Pincode', cell: (l) => <Link to={paths.pincode(code, l.pin)} className="font-medium text-brand hover:underline">{l.pin}</Link> },
              { header: 'Updates', cell: (l) => fmtNumber(l.total) },
              { header: 'Centres', cell: (l) => fmtNumber(l.centres) },
              { header: 'Per centre (est.)', cell: (l) => fmtNumber(l.perCentre ?? 0) },
              { header: 'Note', cell: (l) => (l.flag ? FLAG_TEXT[l.flag] : '') },
            ]}
          />
        </Panel>
      </div>
      <Panel
        title="Pincodes with updates but no listed centre"
        subtitle="People there may use a centre in a neighbouring pincode; the data cannot say which."
      >
        <Table
          maxHeight={300}
          rows={uncovered}
          rowKey={(l) => l.pin}
          columns={[
            { header: 'Pincode', cell: (l) => l.pin },
            { header: 'Biometric', cell: (l) => fmtNumber(l.biometric) },
            { header: 'Demographic', cell: (l) => fmtNumber(l.demographic) },
            { header: 'Total updates', cell: (l) => fmtNumber(l.total) },
          ]}
        />
      </Panel>
      <ActivityNotes m={m} perCentre />
    </section>
  );
}
