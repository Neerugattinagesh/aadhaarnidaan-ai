import axios from 'axios';
import { API_URL, http } from './http';
import type { MbuRow, SchemeDistRow, SchemeRow, MigRow, SocioRow, DemoRow, BioRow, EnrolRow, AnomalyRow, Dossier, FlagRow, ForecastRow, IndexRow, National, RecRow } from '@/types/diagnosis';

const DATA = ((import.meta.env.VITE_DATA_URL as string | undefined) || `${import.meta.env.BASE_URL}data`).replace(/\/$/, '');
const cache = new Map<string, Promise<unknown>>();

function load<T>(file: string, url?: string): Promise<T> {
  const target = url ?? `${DATA}/diagnosis/${file}`;
  let hit = cache.get(target);
  if (!hit) {
    hit = (url ? http.get<T>(target) : axios.get<T>(target, { responseType: 'json', transformResponse: (r) => r }))
      .then((r) => {
        // The dev server answers a missing file with the web page, so check before parsing.
        const raw = r.data as unknown;
        if (typeof raw === 'string') {
          if (raw.trimStart().startsWith('<')) throw new Error(`Could not load diagnosis/${file}: the server returned a web page instead of data. Check that public/data/diagnosis exists and VITE_DATA_URL is empty or correct.`);
          return JSON.parse(raw) as T;
        }
        return raw as T;
      })
      .catch((e: unknown) => {
        cache.delete(target);
        throw new Error(axios.isAxiosError(e) && e.response ? `Could not load diagnosis/${file} (HTTP ${e.response.status}). Run "python pipeline/run_all.py" first.` : e instanceof Error ? e.message : `Could not load ${file}`);
      });
    cache.set(target, hit);
  }
  return hit as Promise<T>;
}

export const diagnosisApi = {
  index: () => load<IndexRow[]>('index.json', API_URL ? '/api/index' : undefined),
  national: () => load<National>('national.json', API_URL ? '/api/national' : undefined),
  v8map: () => load<Record<string, string>>('v8_district_map.json'),
  enrolmentReview: () => load<EnrolRow[]>('enrolment_review.json'),
  migration: () => load<MigRow[]>('migration.json'),
  mbu: () => load<MbuRow[]>('mbu.json'),
  schemesDistrict: () => load<SchemeDistRow[]>('schemes_district.json'),
  schemes: () => load<SchemeRow[]>('schemes.json'),
  socioeconomic: () => load<SocioRow[]>('socioeconomic.json'),
  demographic: () => load<DemoRow[]>('demographic.json'),
  weather: () => load<{ source: string; built: string; months: string[]; rows: { key: string; p: (number | null)[]; t: (number | null)[] }[] }>('weather.json'),
  biometric: () => load<BioRow[]>('biometric.json'),
  anomalies: () => load<AnomalyRow[]>('anomalies.json'),
  forecasts: () => load<ForecastRow[]>('forecasts.json'),
  recommendations: () => load<RecRow[]>('recommendations.json'),
  pinFlags: () => load<FlagRow[]>('pin_flags.json'),
  pinIndex: () => load<Record<string, string>>('pin_index.json'),
  buildReport: () => load<Record<string, any>>('build_report.json'),
  district: (key: string) => load<Dossier>(`districts/${key.replace('|', '__')}.json`, API_URL ? `/api/districts/${key.replace('|', '__')}` : undefined),
};
