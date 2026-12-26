import { Building2, GraduationCap, Mailbox, MapPin } from 'lucide-react';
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
import MapView, { MapLegend } from '@/components/map/MapView';
import { centreMarker, typeLegend } from '@/components/map/centreMarkers';
import { distinct, groupBy, mix, typesIn } from '@/data/aggregate';
import { useStateData } from '@/hooks/useData';
import { areaFindings } from '@/utils/findings';
import { fmtNumber, offersEnrolment, pct, slug, typeColor } from '@/utils/format';
import { paths } from '@/utils/routes';

export default function SubDistrictDashboard() {
  const { code = '', district = '', sub = '' } = useParams();
  const navigate = useNavigate();
  const sd = useStateData(code);
  if (sd.error) return <DataError message={sd.error} />;
  if (sd.loading || !sd.data) return <Loading label="Loading centres" />;

  const all = sd.data.centres;
  const centres = all.filter((c) => slug(c.district) === district && slug(c.subDistrict) === sub);
  if (!centres.length) return <EmptyState title="Sub-district not found" hint="Pick one from the list above." />;

  const districtName = centres[0].district;
  const name = centres[0].subDistrict;
  const places = groupBy(centres, (c) => c.village);
  const enrol = centres.filter((c) => offersEnrolment(c.type)).length;

  return (
    <>
      <PageHeader
        title={name}
        subtitle={`Sub-district in ${districtName}`}
        crumbs={[
          { label: 'India', to: '/national' },
          { label: sd.data.name, to: paths.state(code) },
          { label: districtName, to: paths.district(code, districtName) },
          { label: name },
        ]}
        controls={<GeoSelector level="subdistrict" code={code} centres={all} district={districtName} sub={name} />}
      />

      <KpiRow>
        <StatCard icon={Building2} label="Listed centres" value={fmtNumber(centres.length)} />
        <StatCard icon={Mailbox} label="Pincodes with a centre" value={fmtNumber(distinct(centres, (c) => c.pin))} tone="green" />
        <StatCard icon={MapPin} label="Villages and towns" value={fmtNumber(places.length)} tone="orange" />
        <StatCard icon={GraduationCap} label="Offer enrolment" value={`${pct(enrol, centres.length)}%`} tone="green" hint={`${fmtNumber(enrol)} centres`} />
      </KpiRow>

      <div className="mb-6 grid gap-6 xl:grid-cols-5">
        <Panel title="Centre locations" subtitle="Select a centre to open it." className="xl:col-span-3">
          <MapView
            label={`Map of centres in ${name}`}
            height={380}
            zoom={13}
            markers={centres.map((c) => centreMarker(c, { radius: 7, onClick: () => navigate(paths.centre(code, c.id)) }))}
          />
          <MapLegend items={typeLegend(typesIn(centres))} />
        </Panel>
        <Panel title="Services offered" className="xl:col-span-2">
          <DonutChart data={mix(centres, (c) => c.type)} label="Centres by service level" colorFor={typeColor} />
        </Panel>
      </div>

      <Panel title="Centres" className="mb-6">
        <Table
          maxHeight={420}
          rows={centres}
          rowKey={(c) => c.id}
          columns={[
            { header: 'Village / town', cell: (c) => <Link to={paths.centre(code, c.id)} className="font-medium text-brand hover:underline">{c.village}</Link> },
            { header: 'Operator', cell: (c) => c.operator },
            { header: 'Service level', cell: (c) => c.type },
            { header: 'Pincode', cell: (c) => <Link to={paths.pincode(code, c.pin)} className="text-brand hover:underline">{c.pin}</Link> },
          ]}
        />
      </Panel>

      <FindingsPanel items={areaFindings(centres, 'village', (c) => c.village)} />
    </>
  );
}
