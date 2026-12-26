/**
 * Loads the JSON produced by scripts/convert-centres.mjs.
 * Files are cached in memory, so each state is downloaded once per visit.
 * Set VITE_DATA_URL to host the data files somewhere else.
 */
import type { ActivityManifest, ActivityStateFile, Manifest, StateData } from '@/types';

const DATA = ((import.meta.env.VITE_DATA_URL as string | undefined) || `${import.meta.env.BASE_URL}data`).replace(/\/$/, '');
const cache = new Map<string, Promise<unknown>>();

function load<T>(file: string): Promise<T> {
  let hit = cache.get(file);
  if (!hit) {
    hit = fetch(`${DATA}/${file}`)
      .then((r) => {
        if (!r.ok) throw new Error(`Could not load ${file} (HTTP ${r.status}).`);
        return r.json();
      })
      .catch((e: unknown) => {
        cache.delete(file);
        throw e instanceof SyntaxError ? new Error(`${file} is missing or not valid JSON.`) : e;
      });
    cache.set(file, hit);
  }
  return hit as Promise<T>;
}

export const api = {
  manifest: () => load<Manifest>('manifest.json'),
  stateData: (code: string) => load<StateData>(`states/${code}.json`),
  /** Update activity is optional: it only exists after `npm run activity`. */
  activityManifest: () => load<ActivityManifest>('activity/manifest.json'),
  activityState: (code: string) => load<ActivityStateFile>(`activity/${code}.json`),
};
