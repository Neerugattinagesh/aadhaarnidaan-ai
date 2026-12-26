/** Shapes of the files written by pipeline/run_all.py into public/data/diagnosis/. */
export type Tier = 'CRITICAL' | 'HIGH' | 'MODERATE' | 'LOW';

export interface IndexRow {
  key: string;
  file: string;
  state: string;
  district: string;
  dcri: number | null;
  tier: Tier | null;
  rank: number | null;
  rank_in_state: number | null;
  status: string;
  components: Record<string, number | null>;
  components_available: number;
  drivers: string[];
  data_confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  population_2025_est: number | null;
  centres: number | null;
  anomalies_investigated: number;
  anomalies_unexplained: number;
  forecast_decline_risk: boolean;
  quality_codes: string[];
  lat: number | null;
  lon: number | null;
  top_action: string | null;
  pins_high_priority: number; pins_review: number; pins_total: number; secc_reliability: string | null; enrol_review: string | null; enrol_per_1000: number | null; holders_formula: number | null; bio_per_1000_5_17: number | null; bio_yoy: number | null;
}

export interface Jsonish { [k: string]: any }

export interface National extends Jsonish {
  version: string;
  built_utc: string;
  districts: number;
  ranked: number;
  tiers: Record<string, number>;
  weights: Record<string, number>;
  months: string[];
  partial_months: string[];
  truncated_states: string[];
  weather_loaded: boolean;
}

export interface TimelinePoint {
  month: string;
  total: number | null;
  bio: number | null;
  demo: number | null;
  partial: boolean;
  district_index?: number | null;
  national_index?: number | null;
  demo_5_17?: number | null; demo_17p?: number | null; bio_5_17?: number | null; bio_17p?: number | null;
  enrol_0_5?: number; enrol_5_17?: number; enrol_18p?: number;
}

export interface Dossier extends Jsonish {
  key: string;
  state: string;
  district: string;
  headline: Jsonish;
  dcri: Jsonish;
  timeline: TimelinePoint[];
  quality_flags: Jsonish[];
  anomalies: Jsonish[];
  recommendations: Jsonish[];
}

export interface AnomalyRow {
  key: string; state: string; district: string; month: string; value: number; trailing_mean: number; change_pct: number; national_change_pct: number;
  robust_z: number; severity: string; outcome: string; best: string | null; best_confidence: number | null; verdicts: Record<string, string>;
}
export interface ForecastRow { key: string; state: string; district: string; change_pct: number; max_p_drop_25pct: number; decline_risk: boolean; next_month: number | null; method: string; tier: Tier | null }
export interface RecRow { key: string; state: string; district: string; code: string; title: string; priority: number; evidence_strength: string; tier: Tier | null }
export interface FlagRow { pin: string; key: string; state: string; district: string; change_pct: number | null; last: number; baseline: number; centres: number; status: string }
export type PinStatus = 'HIGH_PRIORITY' | 'REVIEW' | 'RECORDS_MOVED' | 'WATCH' | 'NORMAL' | 'LOW_VOLUME' | 'NOT_ASSESSED_DATA_INCOMPLETE';
export interface PinRow { pin: string; series: number[]; last: number; trailing_3m_mean: number; change_pct: number | null; status: PinStatus; centres: number; lat: number | null; lon: number | null; vol12: number }

export interface EnrolRow { key: string; state: string; district: string; level: 'REVIEW' | 'WATCH'; flags: string[]; enrol_total: number | null; per_1000: number | null; adult_per_1000: number | null; child_per_1000: number | null; adult_vs_median: number | null; top3_pin_share: number | null; peak_month: string | null; peak_ratio: number | null; dup_share: number | null; state_penetration_pct: number | null; saturation_context: string }

export interface BioRow { key: string; state: string; district: string; b517: number | null; b17p: number | null; total: number | null; share: number | null; p517: number | null; p17p: number | null; pct517: number | null; yoy: number | null; dup: number | null; incomplete: boolean }
export interface DemoRow { key: string; state: string; district: string; d517: number | null; d17p: number | null; total: number | null; share: number | null; p517: number | null; p17p: number | null; pct17p: number | null; yoy: number | null; dup: number | null; incomplete: boolean }
export interface MigRow { key: string; state: string; district: string; reliability: string; pop: number | null; not_born_here: number | null; other_state_born: number | null; recent_per_1000: number | null; recent_other_state: number | null; top_origin: string | null }

export interface SocioRow { key: string; state: string; district: string; index: number | null; band: string | null; aspirational: boolean; reliability: string | null; households?: number | null; weakest?: string }
export interface SchemeMeasure { key: string; label: string; nfhs5: number | null; nfhs4: number | null; change: number | null }
export interface SchemeRow { state: string; measures: SchemeMeasure[] }
export type SchemeDistRow = { key: string; state: string; district: string; match: string } & Record<string, string | number | null>;
export interface MbuRow { key: string; state: string; district: string; condition: 'A' | 'B' | 'C' | 'D' | 'E'; demand_signal: boolean; access_gap: boolean; children_0_6_est: number | null; holders_est: number | null; bio_5_17_2025: number | null; bio_5_17_per_1000: number | null; bio_percentile: number | null; yoy: number | null; shortfall: boolean; large_schools: number | null; far_schools: number | null; far_students: number | null; far_share: number | null; centres: number | null; pins_with_centre_share: number | null; camp_candidates: number; top_school: string | null; last12_bio_5_17: number | null; truncated: boolean }
