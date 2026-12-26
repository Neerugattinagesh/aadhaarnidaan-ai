import { useEffect } from 'react';
import { Circle, CircleMarker, MapContainer, TileLayer, Tooltip, useMap } from 'react-leaflet';
import L from 'leaflet';
import { STATUS_STYLE } from './bits';

const TILE = import.meta.env.VITE_MAP_TILE_URL || 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTR = import.meta.env.VITE_MAP_ATTRIBUTION || '&copy; OpenStreetMap contributors';
export const COND_COLOR: Record<string, string> = { A: '#DC2626', B: '#F59E0B', C: '#16A34A', D: '#64748B', E: '#0EA5E9' };
const fmt = (n: number | null | undefined) => (n == null ? 'n/a' : n.toLocaleString('en-IN'));

function Fit({ pts, k }: { pts: [number, number][]; k: string }) {
  const map = useMap();
  useEffect(() => {
    if (!pts.length) return;
    if (pts.length === 1) { map.setView(pts[0], 10); return; }
    const lats = pts.map((p) => p[0]).sort((a, b) => a - b), lons = pts.map((p) => p[1]).sort((a, b) => a - b);
    const at = (l: number[], q: number) => l[Math.min(l.length - 1, Math.max(0, Math.round(q * (l.length - 1))))];
    const lo = pts.length > 40 ? 0.02 : 0, hi = pts.length > 40 ? 0.98 : 1;
    map.fitBounds(L.latLngBounds([at(lats, lo), at(lons, lo)], [at(lats, hi), at(lons, hi)]), { padding: [30, 30], maxZoom: 12 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [k, map]);
  return null;
}

export interface MbuDot { key: string; district: string; state: string; condition: string; lat: number; lon: number; far_students: number | null; far_share: number | null; bio_per_1000: number | null; children: number | null }

/** All districts as dots coloured by camp condition (A-E). Click opens the district's MBU dashboard. */
export function MbuNationalMap({ dots, onSelect, height = 480 }: { dots: MbuDot[]; onSelect: (key: string) => void; height?: number }) {
  const maxS = Math.max(1, ...dots.map((d) => d.far_students ?? 0));
  return (
    <div className="overflow-hidden rounded-2xl border border-sky-100" style={{ height }} role="region" aria-label="Map of districts by MBU camp condition">
      <MapContainer center={[22.5, 79]} zoom={5} scrollWheelZoom={false} preferCanvas style={{ height: '100%', width: '100%' }}>
        <TileLayer url={TILE} attribution={ATTR} />
        <Fit pts={dots.map((d) => [d.lat, d.lon] as [number, number])} k={`${dots.length}:${dots[0]?.key}`} />
        {dots.map((d) => (
          <CircleMarker key={d.key} center={[d.lat, d.lon]} radius={4 + 9 * Math.sqrt((d.far_students ?? 0) / maxS)} eventHandlers={{ click: () => onSelect(d.key) }}
            pathOptions={{ color: '#fff', weight: 1, fillColor: COND_COLOR[d.condition] ?? '#64748B', fillOpacity: 0.85 }}>
            <Tooltip direction="top" offset={[0, -4]}><strong>{d.district}</strong>, {d.state}<div>Condition {d.condition}</div><div>Students far from a centre: {fmt(d.far_students)}{d.far_share != null ? ` (${Math.round(d.far_share * 100)}%)` : ''}</div><div>Updates 5–17 per 1,000: {d.bio_per_1000 == null ? 'n/a' : d.bio_per_1000.toFixed(1)}</div></Tooltip>
          </CircleMarker>
        ))}
      </MapContainer>
    </div>
  );
}

export interface DistrictMapData {
  pins: { pin: string; lat: number | null; lon: number | null; status: string; change_pct: number | null; vol12: number }[];
  centres: { id: string; name: string; village: string; pin: string; lat: number; lon: number }[];
  schools: { school: string; pin: string; students: number; km_to_nearest_centre: number; lat: number; lon: number }[];
  fallback?: { lat: number; lon: number } | null;
}
export interface MbuLayers { pins: boolean; centres: boolean; schools: boolean; rings: boolean }

/** One district: PIN activity, listed centres, camp-candidate schools (with a 5 km ring = the 'far from a centre' distance). */
export function MbuDistrictMap({ data, layers, height = 520 }: { data: DistrictMapData; layers: MbuLayers; height?: number }) {
  const pp = data.pins.filter((p) => p.lat != null && p.lon != null) as (DistrictMapData['pins'][number] & { lat: number; lon: number })[];
  const pts: [number, number][] = [...pp.map((p) => [p.lat, p.lon] as [number, number]), ...data.centres.map((c) => [c.lat, c.lon] as [number, number]), ...data.schools.map((s) => [s.lat, s.lon] as [number, number])];
  if (!pts.length && data.fallback) pts.push([data.fallback.lat, data.fallback.lon]);
  const maxVol = Math.max(1, ...pp.map((p) => p.vol12)), maxSt = Math.max(1, ...data.schools.map((s) => s.students));
  return (
    <div className="overflow-hidden rounded-2xl border border-sky-100" style={{ height }} role="region" aria-label="Map of centres, PINs and camp-candidate schools">
      <MapContainer center={[22.5, 79]} zoom={5} scrollWheelZoom={false} preferCanvas style={{ height: '100%', width: '100%' }}>
        <TileLayer url={TILE} attribution={ATTR} />
        <Fit pts={pts} k={`${pp.length}:${data.centres.length}:${data.schools.length}:${pts[0]?.join(',')}`} />
        {layers.pins && pp.map((p) => (
          <CircleMarker key={p.pin} center={[p.lat, p.lon]} radius={5 + 8 * Math.sqrt(p.vol12 / maxVol)} pathOptions={{ color: '#fff', weight: 1.2, fillColor: STATUS_STYLE[p.status as keyof typeof STATUS_STYLE]?.color ?? '#94A3B8', fillOpacity: 0.55 }}>
            <Tooltip direction="top" offset={[0, -4]}><strong>PIN {p.pin}</strong><div>{STATUS_STYLE[p.status as keyof typeof STATUS_STYLE]?.label ?? p.status}{p.change_pct != null ? ` · ${p.change_pct > 0 ? '+' : ''}${p.change_pct.toFixed(0)}%` : ''}</div><div>12-month volume {fmt(p.vol12)}</div></Tooltip>
          </CircleMarker>
        ))}
        {layers.rings && data.schools.map((s) => <Circle key={`r${s.school}${s.pin}`} center={[s.lat, s.lon]} radius={5000} interactive={false} pathOptions={{ color: '#F58220', weight: 2, dashArray: '5 4', fillColor: '#F58220', fillOpacity: 0.12 }} />)}
        {layers.centres && data.centres.map((c) => (
          <CircleMarker key={c.id} center={[c.lat, c.lon]} radius={4} pathOptions={{ color: '#0A2A5E', weight: 1.5, fillColor: '#12B5FF', fillOpacity: 1 }}>
            <Tooltip direction="top" offset={[0, -3]}><strong>{c.name}</strong><div>{c.village} · PIN {c.pin}</div></Tooltip>
          </CircleMarker>
        ))}
        {layers.schools && data.schools.map((s) => (
          <CircleMarker key={`s${s.school}${s.pin}`} center={[s.lat, s.lon]} radius={6 + 7 * Math.sqrt(s.students / maxSt)} pathOptions={{ color: '#7C2D12', weight: 2, fillColor: '#F58220', fillOpacity: 0.95 }}>
            <Tooltip direction="top" offset={[0, -4]}><strong>{s.school}</strong><div>PIN {s.pin} · {fmt(s.students)} students (school roll)</div><div>{s.km_to_nearest_centre.toFixed(1)} km to the nearest listed centre</div></Tooltip>
          </CircleMarker>
        ))}
      </MapContainer>
    </div>
  );
}
