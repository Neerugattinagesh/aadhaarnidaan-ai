import { useEffect } from 'react';
import { CircleMarker, MapContainer, TileLayer, Tooltip, useMap } from 'react-leaflet';
import L from 'leaflet';

export interface MapMarker {
  id: string;
  lat: number;
  lng: number;
  title: string;
  subtitle?: string;
  color: string;
  radius?: number;
  /** Draw faded, for context markers around a selected one. */
  muted?: boolean;
  onClick?: () => void;
}

interface Props {
  markers: MapMarker[];
  height?: number;
  /** Zoom to use when there is a single marker. */
  zoom?: number;
  label: string;
}

const TILE_URL = import.meta.env.VITE_MAP_TILE_URL || 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION = import.meta.env.VITE_MAP_ATTRIBUTION || '&copy; OpenStreetMap contributors';

function FitToMarkers({ markers, zoom }: { markers: MapMarker[]; zoom: number }) {
  const map = useMap();
  const fitKey = `${markers.length}:${markers[0]?.id}:${markers[markers.length - 1]?.id}`;
  useEffect(() => {
    if (markers.length === 0) return;
    if (markers.length === 1) {
      map.setView([markers[0].lat, markers[0].lng], zoom);
      return;
    }
    // With many markers, ignore the farthest 1% on each side so one mislocated centre cannot squash the map.
    let box: L.LatLngBounds;
    if (markers.length >= 100) {
      const lats = markers.map((m) => m.lat).sort((a, b) => a - b);
      const lngs = markers.map((m) => m.lng).sort((a, b) => a - b);
      const at = (list: number[], p: number) => list[Math.min(list.length - 1, Math.max(0, Math.round(p * (list.length - 1))))];
      box = L.latLngBounds([at(lats, 0.01), at(lngs, 0.01)], [at(lats, 0.99), at(lngs, 0.99)]);
    } else {
      box = L.latLngBounds(markers.map((m) => [m.lat, m.lng] as [number, number]));
    }
    map.fitBounds(box, { padding: [28, 28], maxZoom: 12 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey, map, zoom]);
  return null;
}

const esc = (v: string) => v.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

export default function MapView({ markers, height = 380, zoom = 12, label }: Props) {
  // With thousands of markers, creating a tooltip for each is slow. Build them on first hover instead.
  const lazy = markers.length > 1500;
  return (
    <div className="overflow-hidden rounded-xl border border-sky-100" style={{ height }} role="region" aria-label={label}>
      <MapContainer center={[22.5, 79]} zoom={4} scrollWheelZoom={false} preferCanvas style={{ height: '100%', width: '100%' }}>
        <TileLayer url={TILE_URL} attribution={ATTRIBUTION} />
        <FitToMarkers markers={markers} zoom={zoom} />
        {markers.map((m) => (
          <CircleMarker
            key={m.id}
            center={[m.lat, m.lng]}
            radius={m.radius ?? 5}
            pathOptions={{
              color: '#ffffff',
              weight: m.muted ? 1 : 1.5,
              fillColor: m.color,
              fillOpacity: m.muted ? 0.45 : 0.9,
            }}
            eventHandlers={{
              ...(m.onClick ? { click: m.onClick } : {}),
              ...(lazy
                ? {
                    mouseover: (e: L.LeafletMouseEvent) => {
                      const layer = e.target as L.CircleMarker;
                      if (!layer.getTooltip()) {
                        layer.bindTooltip(`<strong>${esc(m.title)}</strong>${m.subtitle ? `<div>${esc(m.subtitle)}</div>` : ''}`, { direction: 'top', offset: [0, -4] }).openTooltip();
                      }
                    },
                  }
                : {}),
            }}
          >
            {!lazy && (
              <Tooltip direction="top" offset={[0, -4]}>
                <strong>{m.title}</strong>
                {m.subtitle && <div>{m.subtitle}</div>}
              </Tooltip>
            )}
          </CircleMarker>
        ))}
      </MapContainer>
    </div>
  );
}

export function MapLegend({ items }: { items: { color: string; label: string }[] }) {
  return (
    <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-500">
      {items.map((i) => (
        <span key={i.label} className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: i.color }} /> {i.label}
        </span>
      ))}
    </div>
  );
}
