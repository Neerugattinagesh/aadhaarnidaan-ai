import { Building2, Layers, MapPin, Mailbox, GraduationCap } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import PageHeader from '@/components/ui/PageHeader';
import StatCard from '@/components/ui/StatCard';
import KpiRow from '@/components/ui/KpiRow';
import Panel from '@/components/ui/Panel';
import Table from '@/components/ui/Table';
import FindingsPanel from '@/components/ui/FindingsPanel';
import PendingPanel from '@/components/ui/PendingPanel';
import StateActivity from '@/components/activity/StateActivity';
import GeoSelector from '@/components/ui/GeoSelector';
import Loading, { EmptyState } from '@/components/ui/Loading';
import DataError from '@/components/ui/DataError';
import BarList from '@/components/charts/BarList';
import DonutChart from '@/components/charts/DonutChart';
import MapView, { MapLegend } from '@/components/map/MapView';
import { centreMarker, typeLegend } from '@/components/map/centreMarkers';
import { distinct, groupBy, mix, typesIn } from '@/data/aggregate';
import { useStateData } from '@/hooks/useData';
import { areaFindings } from '@/utils/findings';
import { fmtNumber, offersEnrolment, pct, typeColor } from '@/utils/format';
import { paths } from '@/utils/routes';

export default function StateDashboard() {
  const { code = '' } = useParams();
  const navigate = useNavigate();
  const sd = useStateData(code);
  if (sd.error) return <DataError message={sd.error} />;
  if (sd.loading || !sd.data) return <Loading label="Loading centres" />;
  const s = sd.data;
  const centres = s.centres;
  if (!centres.length) return <EmptyState title="No centres listed for this state" />;

  const districts = groupBy(centres, (c) => c.district);
  const enrol = centres.filter((c) => offersEnrolment(c.type)).length;
  const first = centres[0];

  return (
    <>
      <PageHeader
        title={s.name}
        subtitle="Centres by district, service level and operator."
        crumbs={[{ label: 'India', to: '/national' }, { label: s.name }]}
        controls={<GeoSelector level="state" code={code} centres={centres} district={first.district} />}
      />

      <KpiRow>
        <StatCard icon={Building2} label="Listed centres" value={fmtNumber(centres.length)} />
        <StatCard icon={MapPin} label="Districts" value={fmtNumber(districts.length)} tone="green" />
        <StatCard icon={Layers} label="Sub-districts" value={fmtNumber(distinct(centres, (c) => `${c.district}|${c.subDistrict}`))} tone="orange" />
        <StatCard icon={Mailbox} label="Pincodes with a centre" value={fmtNumber(distinct(centres, (c) => c.pin))} />
        <StatCard icon={GraduationCap} label="Offer enrolment" value={`${pct(enrol, centres.length)}%`} tone="green" hint={`${fmtNumber(enrol)} centres`} />
      </KpiRow>

      <div className="mb-6 grid gap-6 xl:grid-cols-5">
        <Panel title="Centre locations" subtitle="Each dot is a centre, coloured by service level. Select one to open it." className="xl:col-span-3">
          <MapView
            label={`Map of centres in ${s.name}`}
            height={440}
            markers={centres.map((c) => centreMarker(c, { radius: centres.length > 3000 ? 3 : 4.5, onClick: () => navigate(paths.centre(code, c.id)) }))}
          />
          <MapLegend items={typeLegend(typesIn(centres))} />
        </Panel>
        <Panel title="Districts with the most centres" subtitle="Select a bar to open the district." className="xl:col-span-2">
          <BarList
            label="Number of centres by district, top 15"
            data={districts.slice(0, 15).map((g) => ({ name: g.name, value: g.centres.length }))}
            onSelect={(name) => navigate(paths.district(code, name))}
          />
        </Panel>
      </div>

      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Panel title="Services offered">
          <DonutChart data={mix(centres, (c) => c.type)} label="Centres by service level" colorFor={typeColor} />
        </Panel>
        <Panel title="Operators">
          <DonutChart data={mix(centres, (c) => c.operator, 6)} label="Centres by operator" />
        </Panel>
      </div>

      <Panel title="Districts" className="mb-6">
        <Table
          maxHeight={420}
          rows={districts}
          rowKey={(g) => g.name}
          columns={[
            { header: 'District', cell: (g) => <Link to={paths.district(code, g.name)} className="font-medium text-brand hover:underline">{g.name}</Link> },
            { header: 'Centres', cell: (g) => fmtNumber(g.centres.length) },
            { header: 'Sub-districts', cell: (g) => distinct(g.centres, (c) => c.subDistrict) },
            { header: 'Pincodes', cell: (g) => distinct(g.centres, (c) => c.pin) },
            { header: 'Offer enrolment', cell: (g) => `${pct(g.centres.filter((c) => offersEnrolment(c.type)).length, g.centres.length)}%` },
          ]}
        />
      </Panel>

      <div className="mb-6">
        <FindingsPanel items={areaFindings(centres, 'district', (c) => c.district)} />
      </div>
      <StateActivity code={code} centres={centres} />

      <PendingPanel />
    </>
  );
}
