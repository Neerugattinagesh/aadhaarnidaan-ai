import { Building2, GraduationCap, Layers, Mailbox, MapPin } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import PageHeader from '@/components/ui/PageHeader';
import StatCard from '@/components/ui/StatCard';
import KpiRow from '@/components/ui/KpiRow';
import Panel from '@/components/ui/Panel';
import Table from '@/components/ui/Table';
import FindingsPanel from '@/components/ui/FindingsPanel';
import PendingPanel from '@/components/ui/PendingPanel';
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
import { fmtNumber, offersEnrolment, pct, slug, typeColor } from '@/utils/format';
import { paths } from '@/utils/routes';

export default function DistrictDashboard() {
  const { code = '', district = '' } = useParams();
  const navigate = useNavigate();
  const sd = useStateData(code);
  if (sd.error) return <DataError message={sd.error} />;
  if (sd.loading || !sd.data) return <Loading label="Loading centres" />;

  const all = sd.data.centres;
  const centres = all.filter((c) => slug(c.district) === district);
  if (!centres.length) return <EmptyState title="District not found" hint="Pick a district from the list above." />;

  const name = centres[0].district;
  const subs = groupBy(centres, (c) => c.subDistrict);
  const pins = groupBy(centres, (c) => c.pin);
  const enrol = centres.filter((c) => offersEnrolment(c.type)).length;

  return (
    <>
      <PageHeader
        title={name}
        subtitle="Centres by sub-district and pincode."
        crumbs={[{ label: 'India', to: '/national' }, { label: sd.data.name, to: paths.state(code) }, { label: name }]}
        controls={<GeoSelector level="district" code={code} centres={all} district={name} />}
      />

      <KpiRow>
        <StatCard icon={Building2} label="Listed centres" value={fmtNumber(centres.length)} />
        <StatCard icon={Layers} label="Sub-districts" value={fmtNumber(subs.length)} tone="green" />
        <StatCard icon={Mailbox} label="Pincodes with a centre" value={fmtNumber(pins.length)} tone="orange" />
        <StatCard icon={MapPin} label="Villages and towns" value={fmtNumber(distinct(centres, (c) => `${c.subDistrict}|${c.village}`))} />
        <StatCard icon={GraduationCap} label="Offer enrolment" value={`${pct(enrol, centres.length)}%`} tone="green" hint={`${fmtNumber(enrol)} centres`} />
      </KpiRow>

      <div className="mb-6 grid gap-6 xl:grid-cols-5">
        <Panel title="Centre locations" subtitle="Select a centre to open it." className="xl:col-span-3">
          <MapView
            label={`Map of centres in ${name}`}
            height={400}
            markers={centres.map((c) => centreMarker(c, { radius: 6, onClick: () => navigate(paths.centre(code, c.id)) }))}
          />
          <MapLegend items={typeLegend(typesIn(centres))} />
        </Panel>
        <Panel title="Sub-districts" subtitle="Number of centres. Select a bar to open it." className="xl:col-span-2">
          <BarList
            label="Number of centres by sub-district"
            data={subs.slice(0, 15).map((g) => ({ name: g.name, value: g.centres.length }))}
            onSelect={(n) => navigate(paths.subdistrict(code, name, n))}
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

      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Panel title="Sub-districts">
          <Table
            maxHeight={360}
            rows={subs}
            rowKey={(g) => g.name}
            columns={[
              { header: 'Sub-district', cell: (g) => <Link to={paths.subdistrict(code, name, g.name)} className="font-medium text-brand hover:underline">{g.name}</Link> },
              { header: 'Centres', cell: (g) => g.centres.length },
              { header: 'Pincodes', cell: (g) => distinct(g.centres, (c) => c.pin) },
              { header: 'Offer enrolment', cell: (g) => `${pct(g.centres.filter((c) => offersEnrolment(c.type)).length, g.centres.length)}%` },
            ]}
          />
        </Panel>
        <Panel title="Pincodes">
          <Table
            maxHeight={360}
            rows={pins}
            rowKey={(g) => g.name}
            columns={[
              { header: 'Pincode', cell: (g) => <Link to={paths.pincode(code, g.name)} className="font-medium text-brand hover:underline">{g.name}</Link> },
              { header: 'Centres', cell: (g) => g.centres.length },
              { header: 'Places', cell: (g) => [...new Set(g.centres.map((c) => c.village))].slice(0, 2).join(', ') },
            ]}
          />
        </Panel>
      </div>

      <div className="mb-6">
        <FindingsPanel items={areaFindings(centres, 'sub-district', (c) => c.subDistrict)} />
      </div>
      <PendingPanel />
    </>
  );
}
