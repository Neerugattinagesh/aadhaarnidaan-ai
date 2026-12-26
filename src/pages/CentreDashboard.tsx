import { ExternalLink } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import PageHeader from '@/components/ui/PageHeader';
import Panel from '@/components/ui/Panel';
import Table from '@/components/ui/Table';
import FindingsPanel from '@/components/ui/FindingsPanel';
import PendingPanel from '@/components/ui/PendingPanel';
import PincodeActivity from '@/components/activity/PincodeActivity';
import GeoSelector from '@/components/ui/GeoSelector';
import Loading, { EmptyState } from '@/components/ui/Loading';
import DataError from '@/components/ui/DataError';
import MapView, { MapLegend } from '@/components/map/MapView';
import { centreMarker, typeLegend } from '@/components/map/centreMarkers';
import { nearest } from '@/data/aggregate';
import { useManifest, useStateData } from '@/hooks/useData';
import { centreFindings } from '@/utils/findings';
import { fmtNumber, typeColor } from '@/utils/format';
import { paths } from '@/utils/routes';

export default function CentreDashboard() {
  const { code = '', id = '' } = useParams();
  const navigate = useNavigate();
  const sd = useStateData(code);
  const manifest = useManifest();
  if (sd.error) return <DataError message={sd.error} />;
  if (sd.loading || !sd.data) return <Loading label="Loading centres" />;

  const all = sd.data.centres;
  const c = all.find((x) => x.id === id);
  if (!c) return <EmptyState title="Centre not found" hint="Pick a centre from the list above." />;

  const near = nearest(c, all, 40);
  const description = manifest.data?.typeDescriptions[c.type];
  const rows: [string, string][] = [
    ['Operator', c.operator],
    ['Service level', description ? `${c.type} (source: ${description})` : c.type],
    ['Village / town', c.village],
    ['Sub-district', c.subDistrict],
    ['District', c.district],
    ['State', sd.data.name],
    ['Pincode', c.pin],
    ['Address', c.address],
    ['Coordinates', `${c.lat.toFixed(5)}, ${c.lng.toFixed(5)}`],
  ];
  if (c.stationId) rows.splice(1, 0, ['Station ID', c.stationId]);

  return (
    <>
      <PageHeader
        title={`${c.village} · ${c.operator}`}
        subtitle={c.type}
        crumbs={[
          { label: 'India', to: '/national' },
          { label: sd.data.name, to: paths.state(code) },
          { label: c.district, to: paths.district(code, c.district) },
          { label: c.pin, to: paths.pincode(code, c.pin) },
          { label: c.village },
        ]}
        controls={<GeoSelector level="centre" code={code} centres={all} district={c.district} pin={c.pin} centreId={c.id} />}
      />

      <div className="mb-6 grid gap-6 xl:grid-cols-5">
        <Panel title="Centre details" className="xl:col-span-2">
          <dl className="space-y-2.5 text-sm">
            {rows.map(([k, v]) => (
              <div key={k} className="grid grid-cols-[8rem_1fr] gap-3">
                <dt className="text-slate-500">{k}</dt>
                <dd className="break-words font-medium">{v}</dd>
              </div>
            ))}
          </dl>
          <a
            href={`https://www.openstreetmap.org/?mlat=${c.lat}&mlon=${c.lng}#map=16/${c.lat}/${c.lng}`}
            target="_blank"
            rel="noreferrer"
            className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline"
          >
            Open in OpenStreetMap <ExternalLink size={14} aria-hidden />
          </a>
        </Panel>
        <Panel title="Location and nearby centres" subtitle="Faded dots are the 40 nearest other centres." className="xl:col-span-3">
          <MapView
            label={`Location of ${c.village} centre`}
            height={380}
            zoom={14}
            markers={[
              ...near.map((n) => centreMarker(n.centre, { radius: 5, muted: true, onClick: () => navigate(paths.centre(code, n.centre.id)) })),
              centreMarker(c, { radius: 11, color: typeColor(c.type) }),
            ]}
          />
          <MapLegend items={typeLegend([c.type])} />
        </Panel>
      </div>

      <Panel title="Closest other centres" className="mb-6">
        <Table
          rows={near.slice(0, 8)}
          rowKey={(n) => n.centre.id}
          columns={[
            { header: 'Centre', cell: (n) => <Link to={paths.centre(code, n.centre.id)} className="font-medium text-brand hover:underline">{n.centre.village} · {n.centre.operator}</Link> },
            { header: 'Distance', cell: (n) => `${fmtNumber(n.km, 1)} km` },
            { header: 'Service level', cell: (n) => n.centre.type },
            { header: 'Pincode', cell: (n) => n.centre.pin },
          ]}
        />
      </Panel>

      <div className="mb-6">
        <FindingsPanel title="Access around this centre" items={centreFindings(c, near, all)} />
      </div>
      <PincodeActivity code={code} pin={c.pin} centres={all.filter((x) => x.pin === c.pin)} forCentre />

      <PendingPanel />
    </>
  );
}
