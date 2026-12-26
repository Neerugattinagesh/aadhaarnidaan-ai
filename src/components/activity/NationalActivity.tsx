import { Activity, Fingerprint, MapPinOff, Scale } from 'lucide-react';
import { Link } from 'react-router-dom';
import Panel from '@/components/ui/Panel';
import StatCard from '@/components/ui/StatCard';
import Table from '@/components/ui/Table';
import Loading from '@/components/ui/Loading';
import MonthlyChart from './MonthlyChart';
import ActivityNotes from './ActivityNotes';
import ActivityMissing from './ActivityMissing';
import { useActivityManifest } from '@/hooks/useData';
import { fmtNumber } from '@/utils/format';
import { paths } from '@/utils/routes';

export default function NationalActivity({ centres }: { centres: number }) {
  const a = useActivityManifest();
  if (a.loading) return <Loading label="Loading update activity" />;
  if (a.error || !a.data) return <ActivityMissing />;
  const m = a.data;
  const t = m.totals;
  const total = t.biometric + t.demographic;
  const partial = new Set(m.quality.statesWithMissingSourceData.map((s) => s.code));
  const comparable = m.states.filter((s) => !partial.has(s.code));

  return (
    <section aria-label="Update activity" className="mb-6 space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Update activity, {m.year}</h2>
        <p className="text-sm text-slate-500">Biometric and demographic updates by pincode, joined to the listed centres.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={Fingerprint} label="Biometric updates" value={fmtNumber(t.biometric)} tone="blue" />
        <StatCard icon={Activity} label="Demographic updates" value={fmtNumber(t.demographic)} tone="orange" />
        <StatCard icon={Scale} label="Updates per listed centre" value={fmtNumber(Math.round(total / centres))} hint="Average; estimate" tone="green" />
        <StatCard
          icon={MapPinOff}
          label="Pincodes with updates but no listed centre"
          value={fmtNumber(t.pincodesWithoutCentre)}
          hint={`${Math.round((t.volumeInPincodesWithoutCentre / total) * 100)}% of all updates`}
          tone="red"
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-5">
        <Panel title="Updates by month" subtitle="Whole country" className="xl:col-span-2">
          <MonthlyChart months={m.months} biometric={m.monthly.biometric} demographic={m.monthly.demographic} label="Monthly biometric and demographic updates, India" />
        </Panel>
        <Panel
          title="States by estimated updates per centre"
          subtitle={`Highest first. ${partial.size} state${partial.size === 1 ? '' : 's'} with missing source rows are listed last and marked partial.`}
          className="xl:col-span-3"
        >
          <Table
            maxHeight={300}
            rows={[...comparable.sort((x, y) => y.updatesPerCentre - x.updatesPerCentre), ...m.states.filter((s) => partial.has(s.code))]}
            rowKey={(s) => s.code}
            columns={[
              {
                header: 'State / UT',
                cell: (s) => (
                  <Link to={paths.state(s.code)} className="font-medium text-brand hover:underline">
                    {s.name}
                    {partial.has(s.code) && <span className="ml-1 rounded bg-amber-100 px-1 text-xs font-normal text-amber-800">partial</span>}
                  </Link>
                ),
              },
              { header: 'Updates', cell: (s) => fmtNumber(s.total) },
              { header: 'Per centre (est.)', cell: (s) => fmtNumber(s.updatesPerCentre) },
              { header: 'Per 1,000 people (2011)', cell: (s) => (s.updatesPer1000People2011 == null ? '–' : fmtNumber(s.updatesPer1000People2011, 1)) },
              { header: 'In pincodes with no centre', cell: (s) => `${s.shareOfVolumeWithoutCentre}%` },
            ]}
          />
          <p className="mt-2 text-xs text-slate-500">
            Population is Census 2011 (out of date; use it to compare states). Andhra Pradesh with Telangana, and Jammu &amp; Kashmir with Ladakh, share one combined 2011 figure.
          </p>
        </Panel>
      </div>

      <ActivityNotes m={m} perCentre />
    </section>
  );
}
