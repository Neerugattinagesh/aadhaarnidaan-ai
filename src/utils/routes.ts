import type { Centre } from '@/types';
import { slug } from './format';

export type Level = 'state' | 'district' | 'subdistrict' | 'pincode' | 'centre';

export const paths = {
  state: (code: string) => `/state/${code}`,
  district: (code: string, district: string) => `/district/${code}/${slug(district)}`,
  subdistrict: (code: string, district: string, sub: string) => `/subdistrict/${code}/${slug(district)}/${slug(sub)}`,
  pincode: (code: string, pin: string) => `/pincode/${code}/${pin}`,
  centre: (code: string, id: string) => `/centre/${code}/${id}`,
};

/** Path of the first entity at `level` inside a non-empty, sorted list of centres. */
export function firstAt(level: Level, code: string, list: Centre[]): string {
  const c = list[0];
  if (!c) return paths.state(code);
  switch (level) {
    case 'state':
      return paths.state(code);
    case 'district':
      return paths.district(code, c.district);
    case 'subdistrict':
      return paths.subdistrict(code, c.district, c.subDistrict);
    case 'pincode':
      return paths.pincode(code, c.pin);
    case 'centre':
      return paths.centre(code, c.id);
  }
}
