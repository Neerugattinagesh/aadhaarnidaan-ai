import type { Centre } from '@/types';
import { groupBy, type Near } from '@/data/aggregate';
import { fmtNumber, offersEnrolment, pct } from './format';

const list = (names: string[], max = 4) =>
  names.length <= max ? names.join(', ') : `${names.slice(0, max).join(', ')} and ${names.length - max} more`;

/** Plain-language observations computed directly from the centre list. No estimates or forecasts. */
export function areaFindings(centres: Centre[], childLabel: string, childKey: (c: Centre) => string): string[] {
  const out: string[] = [];
  const groups = groupBy(centres, childKey);

  if (groups.length > 1) {
    const top = groups[0];
    const low = groups[groups.length - 1];
    out.push(
      `${top.name} has the most centres (${fmtNumber(top.centres.length)}); ${low.name} has the fewest (${fmtNumber(low.centres.length)}).`,
    );
  }

  const demoOnly = centres.filter((c) => !offersEnrolment(c.type)).length;
  if (demoOnly) {
    out.push(
      `${fmtNumber(demoOnly)} of ${fmtNumber(centres.length)} centres (${pct(demoOnly, centres.length)}%) offer only demographic updates, excluding name, gender and date of birth, and no enrolment.`,
    );
  }

  const noEnrol = groups.filter((g) => !g.centres.some((c) => offersEnrolment(c.type))).map((g) => g.name);
  if (noEnrol.length) {
    out.push(
      `${noEnrol.length} of ${groups.length} ${childLabel}s have no centre offering enrolment: ${list(noEnrol)}. Residents there need to travel to another ${childLabel}.`,
    );
  }

  const ops = groupBy(centres, (c) => c.operator);
  if (ops.length > 1) {
    out.push(`${ops[0].name} is the listed operator for ${pct(ops[0].centres.length, centres.length)}% of these centres.`);
  }
  return out;
}

export function centreFindings(centre: Centre, near: Near[], all: Centre[]): string[] {
  const out: string[] = [];
  const samePin = all.filter((c) => c.pin === centre.pin && c.id !== centre.id).length;
  out.push(
    samePin
      ? `${samePin} other centre${samePin > 1 ? 's' : ''} share pincode ${centre.pin}.`
      : `This is the only listed centre in pincode ${centre.pin}.`,
  );
  if (near[0]) out.push(`The nearest other centre is ${near[0].km.toFixed(1)} km away (${near[0].centre.village}).`);
  const within5 = near.filter((n) => n.km <= 5).length;
  out.push(`${within5}${within5 >= near.length ? '+' : ''} other centres are within 5 km.`);
  if (!offersEnrolment(centre.type)) {
    const nextEnrol = all
      .filter((c) => offersEnrolment(c.type))
      .map((c) => ({ c, km: Math.hypot((c.lat - centre.lat) * 111, (c.lng - centre.lng) * 111 * Math.cos((centre.lat * Math.PI) / 180)) }))
      .sort((a, b) => a.km - b.km)[0];
    out.push(
      nextEnrol
        ? `This centre does not offer enrolment. The nearest one that does is about ${nextEnrol.km.toFixed(1)} km away (${nextEnrol.c.village}).`
        : 'This centre does not offer enrolment, and no centre offering it is listed in this state.',
    );
  }
  return out;
}
