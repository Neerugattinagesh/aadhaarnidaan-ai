/**
 * Village camp check: should an Aadhaar camp be arranged for this village?
 *
 * Decided village by village (not the district's verdict copied down), only from data in the project:
 *  - the village's own location (India Post directory) and straight-line distance to the nearest listed centres;
 *  - its PIN's activity, listed centres and large schools 5 km or more from a centre;
 *  - district context (5-17 biometric update rate, SECC deprivation band, aspirational list).
 * Every point added or taken away is listed with its reason, so an officer can see why and overrule it.
 * All thresholds are in RULES below.
 */
import axios from 'axios';

export interface CentreNear { name: string; place: string; pin: string; type: string; km: number }
export type CoordQuality = 'OK' | 'SHARED' | 'PIN' | 'SUSPECT' | 'NONE';
export interface Village { name: string; type: string; lat: number | null; lon: number | null; coord: CoordQuality; near?: CentreNear[]; enrol?: CentreNear; c5?: number; c10?: number; e10?: number }
export interface PinActivity { series: number[]; last: number; trailing_3m_mean: number; change_pct: number | null; status: string; vol12: number; months?: string[] }
export interface PinRec {
  pin: string; key: string | null; district: string | null; state: string; post_district: string; n_districts: number | null; share_main_district: number | null;
  centres: number; enrol_centres: number; activity: PinActivity | null; national_change_pct: number | null;
  far_schools: { school: string; students: number; km: number }[]; far_schools_n: number; far_students: number;
  villages: Village[];
}
export type SearchRow = [name: string, pin: string, district: string, state: string, type: string];

const BASE = `${import.meta.env.BASE_URL}data/villages`.replace(/\/{2,}/g, '/');
const cache = new Map<string, Promise<unknown>>();
function get<T>(path: string): Promise<T> {
  let p = cache.get(path);
  if (!p) {
    p = axios.get<T>(`${BASE}/${path}`, { responseType: 'json' })
      .then((r) => {
        if (typeof r.data === 'string') throw new Error('Village data not found. Run "python pipeline/build/build_villages.py" first.');
        return r.data;
      })
      .catch((e: unknown) => {
        cache.delete(path);
        throw new Error(axios.isAxiosError(e) && e.response ? `Village data not found (HTTP ${e.response.status}). Run "python pipeline/build/build_villages.py" first.` : e instanceof Error ? e.message : 'Could not load village data');
      });
    cache.set(path, p);
  }
  return p as Promise<T>;
}
export const villageApi = {
  search: (letter: string) => get<SearchRow[]>(`search/${/^[a-z]$/.test(letter) ? letter : 'other'}.json`),
  pin: async (pin: string) => (await get<Record<string, PinRec>>(`pins/${pin.slice(0, 3)}.json`))[pin] ?? null,
};

export const RULES = {
  enrolFarKm: 15, enrolMidKm: 8, enrolNearKm: 5, // nearest centre that does new enrolments
  studentsMany: 1000, studentsSome: 300,         // students in this PIN's large schools that are 5 km+ from a centre
  dropPct: -25,                                  // PIN activity fall against its 3-month mean
  mbuLowPercentile: 25,                          // district 5-17 biometric updates per 1,000, national percentile
  roadFactor: 1.4,                               // straight line to typical road distance (explanation only)
};

export type Verdict = 'CAMP_RECOMMENDED' | 'CAMP_WORTH_CONSIDERING' | 'OUTREACH_NOT_CAMP' | 'NOT_NEEDED' | 'CANNOT_DECIDE';
export const VERDICT_TEXT: Record<Verdict, { title: string; tone: string; chip: string }> = {
  CAMP_RECOMMENDED: { title: 'Arrange a camp', tone: 'bg-emerald-600', chip: 'bg-emerald-50 text-emerald-700' },
  CAMP_WORTH_CONSIDERING: { title: 'Camp worth considering', tone: 'bg-amber-500', chip: 'bg-amber-50 text-amber-800' },
  OUTREACH_NOT_CAMP: { title: 'No camp: awareness drive for the nearby centre', tone: 'bg-sky-600', chip: 'bg-sky-50 text-sky-700' },
  NOT_NEEDED: { title: 'No camp needed now', tone: 'bg-slate-500', chip: 'bg-slate-100 text-slate-600' },
  CANNOT_DECIDE: { title: 'Cannot decide from the data', tone: 'bg-slate-400', chip: 'bg-slate-100 text-slate-500' },
};

export interface Point { side: 'access' | 'need'; pts: number; text: string; basis: 'Village' | 'PIN' | 'District' }
export interface Decision { verdict: Verdict; access: number; need: number; points: Point[]; campTypes: string[]; caveats: string[]; unknown: string[]; summary: string; approxDistance: boolean }

const n = (v: number) => v.toLocaleString('en-IN');
const pc = (v: number | null | undefined) => (v == null ? 'n/a' : `${v > 0 ? '+' : ''}${v.toFixed(0)}%`);
const s_ = (k: number, w: string) => `${k} ${w}${k === 1 ? '' : 's'}`;

export function decide(v: Village, p: PinRec, dossier?: any): Decision {
  const pts: Point[] = [], caveats: string[] = [];
  const add = (side: Point['side'], x: number, text: string, basis: Point['basis']) => pts.push({ side, pts: x, text, basis });
  const distOk = v.coord !== 'NONE' && v.enrol != null;
  const approxDistance = v.coord !== 'OK';
  if (v.coord === 'SHARED') caveats.push(`India Post gives ${v.name} the same location as another post office in PIN ${p.pin}, so it was probably placed at the PIN rather than the village. Distances may be off by a few km.`);
  if (v.coord === 'PIN') caveats.push(`India Post has no location for ${v.name}, so the centre of PIN ${p.pin} is used. Distances are approximate.`);
  if (v.coord === 'SUSPECT') caveats.push(`India Post's location for ${v.name} is more than 40 km from the other post offices in PIN ${p.pin}, so it looks wrong. The PIN centre is used instead; distances are approximate.`);
  if (p.n_districts && p.n_districts > 1) caveats.push(`PIN ${p.pin} spans ${p.n_districts} districts; district figures are for ${p.district} (${Math.round((p.share_main_district ?? 0) * 100)}% of the PIN's activity).`);

  // ---- Access: can people from this village reach a centre?
  if (distOk) {
    const e = v.enrol!, road = Math.round(e.km * RULES.roadFactor);
    if (e.km >= RULES.enrolFarKm) add('access', 2, `Nearest centre that does new enrolments (${e.name}, ${e.place}) is ${e.km} km away in a straight line, roughly ${road} km by road.`, 'Village');
    else if (e.km >= RULES.enrolMidKm) add('access', 1, `Nearest centre that does new enrolments (${e.name}, ${e.place}) is ${e.km} km away, roughly ${road} km by road.`, 'Village');
    else if (e.km < RULES.enrolNearKm) add('access', -2, `A centre that does new enrolments is ${e.km} km away (${e.name}, ${e.place}).`, 'Village');
    else add('access', 0, `Nearest centre that does new enrolments is ${e.km} km away (${e.name}, ${e.place}): neither close nor far.`, 'Village');
    if ((v.c5 ?? 0) === 0) add('access', 1, `No listed Aadhaar centre of any kind within 5 km (nearest is ${v.near?.[0]?.km} km away, ${v.near?.[0]?.type.toLowerCase()}).`, 'Village');
    else if ((v.c5 ?? 0) >= 2) add('access', -1, `${v.c5} listed centres within 5 km.`, 'Village');
  }
  if (p.centres === 0) add('access', 1, `PIN ${p.pin} has no listed Aadhaar centre.`, 'PIN');

  // ---- Need: is there evidence of demand?
  if (p.far_students >= RULES.studentsMany) add('need', 2, `${n(p.far_students)} students in ${s_(p.far_schools_n, 'large school')} of this PIN that are 5 km or more from a centre (children due for enrolment or mandatory biometric updates at 5 and 15).`, 'PIN');
  else if (p.far_students >= RULES.studentsSome) add('need', 1, `${n(p.far_students)} students in ${s_(p.far_schools_n, 'large school')} of this PIN that are 5 km or more from a centre.`, 'PIN');
  const a = p.activity;
  if (a && a.change_pct != null && a.change_pct <= RULES.dropPct && a.status === 'HIGH_PRIORITY') {
    if (p.centres === 0) add('need', 1, `Aadhaar activity in PIN ${p.pin} fell ${pc(a.change_pct)} against its 3-month average (India ${pc(p.national_change_pct)}), and the PIN has no centre.`, 'PIN');
    else caveats.push(`Activity in PIN ${p.pin} fell ${pc(a.change_pct)} although the PIN has ${s_(p.centres, 'listed centre')}. Check those centres are open and working before arranging a camp.`);
  }
  if (!a) caveats.push(`No Aadhaar activity rows for PIN ${p.pin} in the update files, so demand in the PIN cannot be measured.`);
  const mbu = dossier?.child_mbu?.proxy_percentile;
  if (typeof mbu === 'number' && mbu <= RULES.mbuLowPercentile) add('need', 1, `In ${p.district}, biometric updates for ages 5-17 per 1,000 residents are in the lowest quarter of districts (percentile ${mbu.toFixed(0)}).`, 'District');
  const se = dossier?.socioeconomic;
  if (se?.available && (se.band === 'MOST_BACKWARD_FIFTH' || se.band === 'BACKWARD')) add('need', 1, `${p.district} is in the ${se.band === 'MOST_BACKWARD_FIFTH' ? 'most deprived fifth' : 'second most deprived group'} of districts on our SECC 2011-12 rural index (${typeof se.index === 'number' ? se.index.toFixed(0) : 'n/a'} of 100).`, 'District');
  else if (se?.aspirational?.aspirational) add('need', 1, `${p.district} is on NITI Aayog's Aspirational Districts list.`, 'District');

  const access = pts.filter((x) => x.side === 'access').reduce((t, x) => t + x.pts, 0);
  const need = pts.filter((x) => x.side === 'need').reduce((t, x) => t + x.pts, 0);
  let verdict: Verdict;
  if (!distOk) verdict = 'CANNOT_DECIDE';
  else if (access >= 2 && need >= 1) verdict = 'CAMP_RECOMMENDED';
  else if (access >= 2) verdict = 'CAMP_WORTH_CONSIDERING';
  else if (access <= -1) verdict = need >= 2 ? 'OUTREACH_NOT_CAMP' : 'NOT_NEEDED';
  else verdict = need >= 2 ? 'CAMP_WORTH_CONSIDERING' : 'NOT_NEEDED';

  const campTypes: string[] = [];
  if (verdict === 'CAMP_RECOMMENDED' || verdict === 'CAMP_WORTH_CONSIDERING') {
    if (p.far_schools.length) campTypes.push(`School camp for enrolment and mandatory biometric updates, starting with ${p.far_schools[0].school} (${n(p.far_schools[0].students)} students, ${p.far_schools[0].km} km from a centre).`);
    if (v.enrol && v.enrol.km >= RULES.enrolMidKm) campTypes.push('Child enrolment (age 0-5) camp at the Anganwadi or gram panchayat office, because the nearest enrolment centre is far.');
    if ((v.c10 ?? 0) === 0) campTypes.push('Mobile Aadhaar unit on a fixed day each month, because there is no listed centre within 10 km.');
    if (!campTypes.length) campTypes.push('One-day camp at the gram panchayat office for enrolment and updates.');
  } else if (verdict === 'OUTREACH_NOT_CAMP') {
    campTypes.push(`Awareness drive pointing residents to ${v.enrol?.name} (${v.enrol?.place}, ${v.enrol?.km} km), and school coordination for mandatory biometric updates.`);
  }
  const unknown = [
    'Village population and how many residents still have no Aadhaar (not in the data).',
    'Whether the listed centres are open, their hours, working kits and daily capacity.',
    'Road distance, terrain and bus routes: distances here are straight lines.',
    'Village-level Aadhaar activity: activity is counted per PIN, so this village cannot be separated from the others in its PIN.',
  ];
  const lead = pts.filter((x) => x.pts !== 0).sort((x, y) => Math.abs(y.pts) - Math.abs(x.pts))[0];
  const summary = verdict === 'CANNOT_DECIDE' ? `No usable location for ${v.name}, so distance to a centre cannot be measured.`
    : `Access ${access > 0 ? '+' : ''}${access}, need ${need > 0 ? '+' : ''}${need}.${lead ? ' Main reason: ' + lead.text : ''}`;
  return { verdict, access, need, points: pts, campTypes, caveats, unknown, summary, approxDistance };
}

/** Plain-text report, in the same style as the district root-cause report. */
export function villageReport(v: Village, p: PinRec, d: Decision): string {
  const L: string[] = [`VILLAGE CAMP CHECK: ${v.name}, PIN ${p.pin}, ${p.district ?? p.post_district}, ${p.state}`];
  L.push('', `Decision: ${VERDICT_TEXT[d.verdict].title}`, `Access score ${d.access} (2 or more = hard to reach). Need score ${d.need} (1 or more = evidence of demand).`);
  L.push('', 'Reasons:'); d.points.forEach((x) => L.push(`- [${x.basis}] ${x.pts > 0 ? '+' : ''}${x.pts} ${x.side}: ${x.text}`));
  if (d.campTypes.length) { L.push('', 'Suggested action:'); d.campTypes.forEach((x) => L.push(`- ${x}`)); }
  if (d.caveats.length) { L.push('', 'Check first:'); d.caveats.forEach((x) => L.push(`- ${x}`)); }
  L.push('', 'Not known from the data:'); d.unknown.forEach((x) => L.push(`- ${x}`));
  L.push('', 'This is a recommendation for an officer to decide, not a verdict.');
  return L.join('\n');
}
