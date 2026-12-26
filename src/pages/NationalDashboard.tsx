import { Building2, Globe2, Layers, MapPin, Mailbox } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import PageHeader from '@/components/ui/PageHeader';
import StatCard from '@/components/ui/StatCard';
import KpiRow from '@/components/ui/KpiRow';
import Panel from '@/components/ui/Panel';
import Table from '@/components/ui/Table';
import PendingPanel from '@/components/ui/PendingPanel';
import Loading from '@/components/ui/Loading';
import DataError from '@/components/ui/DataError';
import BarList from '@/components/charts/BarList';
import DonutChart from '@/components/charts/DonutChart';
import MapView from '@/components/map/MapView';
import NationalActivity from '@/components/activity/NationalActivity';
import { useManifest } from '@/hooks/useData';
import { fmtNumber, pct, typeColor, TYPE_DEMO } from '@/utils/format';
import { paths } from '@/utils/routes';

export default function NationalDashboard() {
  const navigate = useNavigate();
  const m = useManifest();
  if (m.error) return <DataError message={m.error} />;
  if (m.loading || !m.data) return <Loading />;

  const d = m.data;
  const t = d.totals;
  const q = d.quality;
  const codeByName = new Map(d.states.map((s) => [s.name, s.code]));
  const demo = d.types.find((x) => x.name === TYPE_DEMO)?.value ?? 0;
  const notes = [
    q.repairedShiftedRows && `${q.repairedShiftedRows} rows had shifted columns and were repaired (centre name shown as Unknown).`,
    q.droppedDuplicates && `${q.droppedDuplicates} duplicate rows were removed.`,
    q.droppedMissingCoords && `${q.droppedMissingCoords} rows without coordinates were left out.`,
    q.suspectCoordinates && `${q.suspectCoordinates} centres sit 150+ km from the rest of their district. They are kept and listed in data/reports/suspect_coordinates.csv for checking (some, such as Puducherry's Yanam and Mahe, are genuine exclaves).`,
    q.suspectPlaceNames && `${q.suspectPlaceNames} place names look truncated or mistyped (for example a district called "C" and a sub-district called "od"). They are shown as written and listed in data/reports/suspect_place_names.csv.`,
    !d.stationIdReliable && 'Station IDs in the source are rounded and not unique, so they are not shown.',
  ].filter(Boolean) as string[];

  return (
    <>
      <PageHeader
        title="National overview"
        subtitle={`Aadhaar centre network across ${t.states} states and union territories.`}
        crumbs={[{ label: 'India' }]}
      />

      <KpiRow>
        <StatCard icon={Building2} label="Listed centres" value={fmtNumber(t.centres)} tone="blue" />
        <StatCard icon={Globe2} label="States and UTs" value={fmtNumber(t.states)} tone="green" />
        <StatCard icon={MapPin} label="Districts" value={fmtNumber(t.districts)} tone="orange" />
        <StatCard icon={Layers} label="Sub-districts" value={fmtNumber(t.subDistricts)} />
        <StatCard icon={Mailbox} label="Pincodes with a centre" value={fmtNumber(t.pincodes)} tone="green" />
      </KpiRow>

      <div className="mb-6 grid gap-6 xl:grid-cols-5">
        <Panel title="Centres by state" subtitle="Bubble size shows the number of centres. Select a state to open it." className="xl:col-span-3">
          <MapView
            label="Map of Indian states sized by number of centres"
            height={440}
            zoom={5}
            markers={d.states.map((s) => ({
              id: s.code,
              lat: s.lat,
              lng: s.lng,
              title: s.name,
              subtitle: `${fmtNumber(s.centres)} centres · ${pct(s.centres - (s.byType[TYPE_DEMO] ?? 0), s.centres)}% offer enrolment`,
              color: '#0B66C3',
              radius: Math.min(26, 5 + Math.sqrt(s.centres) / 2.8),
              onClick: () => navigate(paths.state(s.code)),
            }))}
          />
        </Panel>
        <Panel title="Top states" subtitle="Number of centres" className="xl:col-span-2">
          <BarList
            label="Number of centres by state, top 15"
            data={d.states.slice(0, 15).map((s) => ({ name: s.name, value: s.centres }))}
            onSelect={(name) => codeByName.has(name) && navigate(paths.state(codeByName.get(name)!))}
          />
        </Panel>
      </div>

      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Panel title="Services offered" subtitle={`${pct(demo, t.centres)}% of centres offer demographic updates only`}>
          <DonutChart data={d.types} label="Centres by service level" colorFor={typeColor} />
        </Panel>
        <Panel title="Largest operators" subtitle="Organisation listed on the centre record">
          <BarList data={d.operators} label="Centres by operator" color="#22A06B" />
        </Panel>
      </div>

      <Panel title="All states and union territories" className="mb-6">
        <Table
          maxHeight={420}
          rows={d.states}
          rowKey={(s) => s.code}
          columns={[
            { header: 'State / UT', cell: (s) => <Link to={paths.state(s.code)} className="font-medium text-brand hover:underline">{s.name}</Link> },
            { header: 'Centres', cell: (s) => fmtNumber(s.centres) },
            { header: 'Districts', cell: (s) => fmtNumber(s.districts) },
            { header: 'Sub-districts', cell: (s) => fmtNumber(s.subDistricts) },
            { header: 'Pincodes', cell: (s) => fmtNumber(s.pincodes) },
            { header: 'Offer enrolment', cell: (s) => `${pct(s.centres - (s.byType[TYPE_DEMO] ?? 0), s.centres)}%` },
          ]}
        />
      </Panel>

      <NationalActivity centres={t.centres} />

      <div className="mb-6">
        <PendingPanel />
      </div>

      <Panel title="About this data" subtitle={`Source: ${d.source}. Generated ${new Date(d.generatedAt).toLocaleDateString('en-IN')}.`}>
        <p className="text-sm text-slate-700">
          {fmtNumber(q.rowsRead)} rows were read and {fmtNumber(q.kept)} centres are shown.
        </p>
        {notes.length > 0 && (
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-600">
            {notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}
