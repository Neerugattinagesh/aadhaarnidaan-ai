import { useEffect } from 'react';
import { CircleMarker, MapContainer, TileLayer, Tooltip, useMap } from 'react-leaflet';
import L from 'leaflet';
import { STATUS_STYLE } from './bits';
import type { PinRow } from '@/types/diagnosis';

export interface CentrePoint { id: string; name: string; village: string; pin: string; type: string; lat: number; lon: number }
export interface Layers { activity: boolean; anomalies: boolean; centres: boolean }
interface Props {
  pins: PinRow[]; centres: CentrePoint[]; layers: Layers; selected: string | null; onSelect: (pin: string) => void;
  fallback?: { lat: number; lon: number } | null; height?: number;
}
const TILE = import.meta.env.VITE_MAP_TILE_URL || 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTR = import.meta.env.VITE_MAP_ATTRIBUTION || '&copy; OpenStreetMap contributors';

function Fit({ pts, k }: { pts: [number, number][]; k: string }) {
  const map = useMap();
  useEffect(() => {
    if (pts.length === 0) return;
    if (pts.length === 1) { map.setView(pts[0], 11); return; }
    const lats = pts.map((p) => p[0]).sort((a, b) => a - b), lons = pts.map((p) => p[1]).sort((a, b) => a - b);
    const at = (l: number[], q: number) => l[Math.min(l.length - 1, Math.max(0, Math.round(q * (l.length - 1))))];
    const lo = pts.length > 40 ? 0.02 : 0, hi = pts.length > 40 ? 0.98 : 1;   // ignore a few far-off points so one stray location cannot squash the map
    map.fitBounds(L.latLngBounds([at(lats, lo), at(lons, lo)], [at(lats, hi), at(lons, hi)]), { padding: [30, 30], maxZoom: 12 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [k, map]);
  return null;
}

export default function DistrictMap({ pins, centres, layers, selected, onSelect, fallback, height = 560 }: Props) {
  const pp = pins.filter((p) => p.lat != null && p.lon != null);
  const pts: [number, number][] = [...pp.map((p) => [p.lat!, p.lon!] as [number, number]), ...centres.map((c) => [c.lat, c.lon] as [number, number])];
  if (pts.length === 0 && fallback) pts.push([fallback.lat, fallback.lon]);
  const maxVol = Math.max(1, ...pp.map((p) => p.vol12));
  return (
    <div className="overflow-hidden rounded-2xl border border-sky-100" style={{ height }} role="region" aria-label="Map of PIN activity and centres in the district">
      <MapContainer center={[22.5, 79]} zoom={5} scrollWheelZoom={false} preferCanvas style={{ height: '100%', width: '100%' }}>
        <TileLayer url={TILE} attribution={ATTR} />
        <Fit pts={pts} k={`${pp.length}:${centres.length}:${pp[0]?.pin}`} />
        {layers.anomalies && pp.filter((p) => p.status === 'HIGH_PRIORITY' || p.status === 'REVIEW').map((p) => (
          <CircleMarker key={`h${p.pin}`} center={[p.lat!, p.lon!]} radius={14 + 12 * Math.sqrt(p.vol12 / maxVol)} interactive={false} pathOptions={{ color: STATUS_STYLE[p.status].color, weight: 1.5, dashArray: '4 3', fillColor: STATUS_STYLE[p.status].color, fillOpacity: 0.14 }} />
        ))}
        {layers.activity && pp.map((p) => (
          <CircleMarker key={p.pin} center={[p.lat!, p.lon!]} radius={5 + 9 * Math.sqrt(p.vol12 / maxVol)}
            pathOptions={{ color: p.pin === selected ? '#0A2A5E' : '#fff', weight: p.pin === selected ? 3 : 1.5, fillColor: STATUS_STYLE[p.status].color, fillOpacity: 0.85 }}
            eventHandlers={{ click: () => onSelect(p.pin) }}>
            <Tooltip direction="top" offset={[0, -4]}><strong>PIN {p.pin}</strong><div>{STATUS_STYLE[p.status].label}{p.change_pct != null ? ` · ${p.change_pct > 0 ? '+' : ''}${p.change_pct.toFixed(0)}%` : ''}</div></Tooltip>
          </CircleMarker>
        ))}
        {layers.centres && centres.map((c) => (
          <CircleMarker key={c.id} center={[c.lat, c.lon]} radius={4} pathOptions={{ color: '#0A2A5E', weight: 1.5, fillColor: '#12B5FF', fillOpacity: 1 }}>
            <Tooltip direction="top" offset={[0, -3]}><strong>{c.name}</strong><div>{c.village} · {c.pin}</div><div>{c.type}</div></Tooltip>
          </CircleMarker>
        ))}
      </MapContainer>
    </div>
  );
}
