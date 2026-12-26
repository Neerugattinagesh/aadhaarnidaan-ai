export interface Centre {
  id: string;
  operator: string;
  /** Only present when the source Station IDs are unique (see manifest.stationIdReliable). */
  stationId?: string;
  pin: string;
  district: string;
  subDistrict: string;
  village: string;
  /** Service level, e.g. "Demographic update only". Descriptions are in manifest.typeDescriptions. */
  type: string;
  address: string;
  lat: number;
  lng: number;
}

export interface StateData {
  code: string;
  name: string;
  centres: Centre[];
}

export interface Mix {
  name: string;
  value: number;
}

export interface StateMeta {
  code: string;
  name: string;
  centres: number;
  districts: number;
  subDistricts: number;
  pincodes: number;
  villages: number;
  lat: number;
  lng: number;
  byType: Record<string, number>;
}

export interface Manifest {
  generatedAt: string;
  source: string;
  stationIdReliable: boolean;
  totals: { centres: number; states: number; districts: number; subDistricts: number; pincodes: number };
  states: StateMeta[];
  operators: Mix[];
  types: Mix[];
  typeDescriptions: Record<string, string>;
  quality: {
    rowsRead: number;
    kept: number;
    droppedMissingCoords: number;
    droppedOutsideIndia: number;
    droppedMissingPlace: number;
    droppedDuplicates: number;
    swappedLatLng: number;
    repairedShiftedRows: number;
    repeatedHeaderRows: number;
    suspectCoordinates: number;
    suspectPlaceNames: number;
    unmappedStates: string[];
  };
}

export interface AuthUser {
  id: string;
  name: string;
  role: string;
  method: 'official' | 'sso';
}

/* ---------- update activity (scripts/build-activity.mjs) ---------- */

/** One pincode's 2025 update counts. mb / md are 12 monthly totals (Jan to Dec) for biometric / demographic. */
export interface ActivityPin {
  pin: string;
  b5: number;
  b17: number;
  d5: number;
  d17: number;
  mb: number[];
  md: number[];
}

export interface ActivityStateFile {
  code: string;
  name: string;
  pincodes: ActivityPin[];
}

export interface ActivityStateSummary {
  code: string;
  name: string;
  centres: number;
  activePincodes: number;
  pincodesWithCentre: number;
  pincodesWithoutCentre: number;
  volumeWithoutCentre: number;
  shareOfVolumeWithoutCentre: number;
  pincodesBiometricDemandButNoEnrolmentCentre: number;
  biometricInThosePincodes: number;
  highLoadPincodes: number;
  biometric: number;
  demographic: number;
  total: number;
  updatesPerCentre: number;
  population2011: number | null;
  updatesPer1000People2011: number | null;
  centresPerLakhPeople2011: number | null;
  perCapitaBasis: string | null;
  biometricMissing: boolean;
  demographicMissing: boolean;
}

export interface ActivityManifest {
  generatedAt: string;
  year: number;
  months: string[];
  perCentreNote: string;
  highLoadThresholdPerCentre: number;
  simulated: { present: boolean; year: number; note: string };
  totals: { biometric: number; demographic: number; activePincodes: number; pincodesWithoutCentre: number; volumeInPincodesWithoutCentre: number };
  monthly: { biometric: number[]; demographic: number[] };
  states: ActivityStateSummary[];
  quality: {
    emptyMonths: { biometric: string[]; demographic: string[] };
    statesWithMissingSourceData: { code: string; name: string; missing: 'biometric' | 'demographic' }[];
    statesReassignedByNeighbour: number;
    labelFixes: string[];
    pinsWithMixedStateLabels: number;
    badRows: number;
    censusLoaded: boolean;
  };
}
