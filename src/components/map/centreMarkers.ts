import type { Centre } from '@/types';
import { typeColor } from '@/utils/format';
import type { MapMarker } from './MapView';

export function centreMarker(c: Centre, extra: Partial<MapMarker> = {}): MapMarker {
  return {
    id: c.id,
    lat: c.lat,
    lng: c.lng,
    title: `${c.village} · ${c.operator}`,
    subtitle: `${c.type} · ${c.pin}`,
    color: typeColor(c.type),
    ...extra,
  };
}

export const typeLegend = (types: string[]) => types.map((t) => ({ color: typeColor(t), label: t }));
