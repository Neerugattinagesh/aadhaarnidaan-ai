import { Building2, GraduationCap, MapPin, Users } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import PageHeader from '@/components/ui/PageHeader';
import StatCard from '@/components/ui/StatCard';
import KpiRow from '@/components/ui/KpiRow';
import Panel from '@/components/ui/Panel';
import Table from '@/components/ui/Table';
import FindingsPanel from '@/components/ui/FindingsPanel';
import GeoSelector from '@/components/ui/GeoSelector';
import Loading, { EmptyState } from '@/components/ui/Loading';
import DataError from '@/components/ui/DataError';
import DonutChart from '@/components/charts/DonutChart';
import PincodeActivity from '@/components/activity/PincodeActivity';
import MapView, { MapLegend } from '@/components/map/MapView';
import { centreMarker, typeLegend } from '@/components/map/centreMarkers';
import { distinct, mix, typesIn } from '@/data/aggregate';
import { useStateData } from '@/hooks/useData';
import { areaFindings } from '@/utils/findings';
import { fmtNumber, offersEnrolment, pct, typeColor } from '@/utils/format';
import { paths } from '@/utils/routes';

export default function PincodeDashboard() {
  const { code = '', pin = '' } = useParams();
  const navigate = useNavigate();
  const sd = useStateData(code);
  if (sd.error) return <DataError message={sd.error} />;
  if (sd.loading || !sd.data) return <Loading label="Loading centres" />;

  const all = sd.data.centres;
  const centres = all.filter((c) => c.pin === pin);
  if (!centres.length) return <EmptyState title="No centres in this pincode" hint="Pick a pincode from the list above." />;

  const districtName = centres[0].district;
  const enrol = centres.filter((c) => offersEnrolment(c.type)).length;

  return (
    <>
      <PageHeader
        title={`Pincode ${pin}`}
        subtitle={[...new Set(centres.map((c) => c.village))].slice(0, 3).join(', ')}
        crumbs={[
          { label: 'India', to: '/national' },
          { label: sd.data.name, to: paths.state(code) },
          { label: districtName, to: paths.district(code, districtName) },
          { label: pin },
        ]}
        controls={<GeoSelector level="pincode" code={code} centres={all} district={districtName} pin={pin} />}
      />

      <KpiRow>
        <StatCard icon={Building2} label="Listed centres" value={fmtNumber(centres.length)} />
        <StatCard icon={MapPin} label="Villages and towns" value={fmtNumber(distinct(centres, (c) => c.village))} tone="orange" />
        <StatCard icon={Users} label="Operators" value={fmtNumber(distinct(centres, (c) => c.operator))} tone="green" />
        <StatCard icon={GraduationCap} label="Offer enrolment" value={`${pct(enrol, centres.length)}%`} tone="green" hint={`${enrol} of ${centres.length}`} />
      </KpiRow>

      <div className="mb-6 grid gap-6 xl:grid-cols-5">
        <Panel title="Centre locations" subtitle="Select a centre to open it." className="xl:col-span-3">
          <MapView
            label={`Map of centres in pincode ${pin}`}
            height={360}
            zoom={14}
            markers={centres.map((c) => centreMarker(c, { radius: 8, onClick: () => navigate(paths.centre(code, c.id)) }))}
          />
          <MapLegend items={typeLegend(typesIn(centres))} />
        </Panel>
        <Panel title="Services offered" className="xl:col-span-2">
          <DonutChart data={mix(centres, (c) => c.type)} label="Centres by service level" colorFor={typeColor} />
        </Panel>
      </div>

      <Panel title="Centres in this pincode" className="mb-6">
        <Table
          rows={centres}
          rowKey={(c) => c.id}
          columns={[
            { header: 'Village / town', cell: (c) => <Link to={paths.centre(code, c.id)} className="font-medium text-brand hover:underline">{c.village}</Link> },
            { header: 'Operator', cell: (c) => c.operator },
            { header: 'Service level', cell: (c) => c.type },
            { header: 'Sub-district', cell: (c) => c.subDistrict },
          ]}
        />
      </Panel>

      <PincodeActivity code={code} pin={pin} centres={centres} />

      <FindingsPanel items={areaFindings(centres, 'village', (c) => c.village)} />
    </>
  );
}
