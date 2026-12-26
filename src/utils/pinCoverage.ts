/**
 * Active PINs and PINs with a listed centre, from the PIN activity rows (the same source as the PIN map and NIDAAN panel).
 * infrastructure.metrics.pins_with_activity counts only PINs that appear in the centre file, so it is often far too low
 * (Namchi: 3, while 11 PINs have activity). When a district's row list is cut short, withCentre is a minimum.
 */
export function pinCoverage(x: any): { active: number; withCentre: number; noCentre: number; partial: boolean } {
  const pc = x?.pincodes ?? {}, rows: any[] = pc.rows ?? [], im = x?.infrastructure?.metrics ?? {};
  if (!rows.length && !pc.pins_total) { const a = im.pins_with_activity ?? 0, w = im.centre_pins ?? 0; return { active: a, withCentre: w, noCentre: a - w, partial: false }; }
  const active = pc.pins_total ?? rows.length, withCentre = rows.filter((r) => (r.centres ?? 0) > 0).length, partial = rows.length < active;
  return { active, withCentre, noCentre: active - withCentre, partial };
}
export const coverageText = (c: ReturnType<typeof pinCoverage>) => `${c.partial ? 'at least ' : ''}${c.withCentre.toLocaleString('en-IN')} of ${c.active.toLocaleString('en-IN')}`;
