import type { Centre, Mix } from '@/types';
import { haversineKm } from '@/utils/format';

export interface Group {
  name: string;
  centres: Centre[];
}

/** Groups centres by a key and sorts the groups from most to fewest centres. */
export function groupBy(centres: Centre[], key: (c: Centre) => string): Group[] {
  const map = new Map<string, Centre[]>();
  for (const c of centres) {
    const k = key(c);
    const list = map.get(k);
    if (list) list.push(c);
    else map.set(k, [c]);
  }
  return [...map]
    .map(([name, list]) => ({ name, centres: list }))
    .sort((a, b) => b.centres.length - a.centres.length || a.name.localeCompare(b.name));
}

export const distinct = (centres: Centre[], key: (c: Centre) => string) => new Set(centres.map(key)).size;

/** Counts by key, keeping the `top` largest and folding the rest into "Other". */
export function mix(centres: Centre[], key: (c: Centre) => string, top = 6): Mix[] {
  const groups = groupBy(centres, key);
  const head = groups.slice(0, top).map((g) => ({ name: g.name, value: g.centres.length }));
  const rest = groups.slice(top).reduce((a, g) => a + g.centres.length, 0);
  return rest ? [...head, { name: 'Other', value: rest }] : head;
}

export const sortCentres = (centres: Centre[]) =>
  [...centres].sort(
    (a, b) =>
      a.district.localeCompare(b.district) ||
      a.subDistrict.localeCompare(b.subDistrict) ||
      a.pin.localeCompare(b.pin) ||
      a.village.localeCompare(b.village),
  );

export interface Near {
  centre: Centre;
  km: number;
}

/** The `n` closest other centres, nearest first. */
export function nearest(from: Centre, all: Centre[], n: number): Near[] {
  return all
    .filter((c) => c.id !== from.id)
    .map((centre) => ({ centre, km: haversineKm(from.lat, from.lng, centre.lat, centre.lng) }))
    .sort((a, b) => a.km - b.km)
    .slice(0, n);
}

export const typesIn = (centres: Centre[]) => [...new Set(centres.map((c) => c.type))].sort();
