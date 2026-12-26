/** Indian number format. Missing values (null, undefined, NaN) show as a dash instead of crashing the page. */
export const fmtNumber = (n: number | null | undefined, digits = 0) =>
  n == null || !isFinite(n) ? '—' : n.toLocaleString('en-IN', { maximumFractionDigits: digits, minimumFractionDigits: digits });

export const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);

/** URL-safe version of a place name. Used for district and sub-district links. */
export const slug = (s: string) => {
  const base = s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  if (base) return base;
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return `n${h.toString(36)}`;
};

export const haversineKm = (aLat: number, aLng: number, bLat: number, bLng: number) => {
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad;
  const dLng = (bLng - aLng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
};

/** Service-level labels written by scripts/convert-centres.mjs. */
export const TYPE_ENROL = 'Enrolment (excl. 18+) + updates';
export const TYPE_ALL = 'Enrolment (all ages) + updates';
export const TYPE_DEMO = 'Demographic update only';

export const offersEnrolment = (type: string) => type.startsWith('Enrolment');

const TYPE_COLORS: Record<string, string> = {
  [TYPE_ENROL]: '#0B66C3',
  [TYPE_ALL]: '#22A06B',
  [TYPE_DEMO]: '#F28C28',
};
export const typeColor = (type: string) => TYPE_COLORS[type] ?? '#64748B';
