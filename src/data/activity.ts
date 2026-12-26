import type { ActivityPin, Centre } from '@/types';
import { offersEnrolment } from '@/utils/format';

export const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

export interface PinLoad {
  pin: string;
  biometric: number;
  demographic: number;
  total: number;
  centres: number;
  enrolmentCentres: number;
  /** Even split of the pincode total across its listed centres. An estimate, not a count. */
  perCentre: number | null;
  flag: 'no-centre' | 'no-biometric-centre' | 'high-load' | null;
}

export const FLAG_TEXT: Record<NonNullable<PinLoad['flag']>, string> = {
  'no-centre': 'No listed centre in this pincode',
  'no-biometric-centre': 'Biometric updates here, but only demographic-only centres',
  'high-load': 'Top 5% load per centre',
};

/** Joins one pincode's activity to the centres listed in it. */
export function pinLoad(rec: ActivityPin, centres: Centre[], highLoad: number): PinLoad {
  const biometric = sum(rec.mb);
  const demographic = sum(rec.md);
  const total = biometric + demographic;
  const enrolmentCentres = centres.filter((c) => offersEnrolment(c.type)).length;
  const perCentre = centres.length ? Math.round(total / centres.length) : null;
  let flag: PinLoad['flag'] = null;
  if (!centres.length) flag = 'no-centre';
  else if (enrolmentCentres === 0 && biometric > 0) flag = 'no-biometric-centre';
  else if (perCentre !== null && perCentre >= highLoad) flag = 'high-load';
  return { pin: rec.pin, biometric, demographic, total, centres: centres.length, enrolmentCentres, perCentre, flag };
}

export function groupByPin(centres: Centre[]): Map<string, Centre[]> {
  const m = new Map<string, Centre[]>();
  for (const c of centres) {
    const list = m.get(c.pin);
    if (list) list.push(c);
    else m.set(c.pin, [c]);
  }
  return m;
}
