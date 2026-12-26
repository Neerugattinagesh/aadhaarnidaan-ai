import type { IndexRow } from '@/types/diagnosis';
import { villageApi } from './villageCamp';

export const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
export const stateSlug = (s: string) => norm(s).replace(/ /g, '-');

export interface Hit { kind: 'state' | 'district' | 'pin' | 'village'; label: string; sub: string; to: string; score: number }

/** Edit distance capped at 2, for typos such as "chitoor" or "vishakapatnam". */
function near(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 2 || a.length < 4) return false;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length] <= (a.length > 7 ? 2 : 1);
}

export function states(idx: IndexRow[]) {
  const m = new Map<string, IndexRow[]>();
  idx.forEach((r) => m.set(r.state, [...(m.get(r.state) ?? []), r]));
  return m;
}

/** Scores one text against the query tokens. 100 exact, 80 prefix, 60 word-prefix, 45 contains, 30 typo. */
function scoreText(text: string, qn: string, toks: string[]): number {
  const t = norm(text); if (!t) return 0;
  if (t === qn) return 100; if (t.startsWith(qn)) return 80;
  const words = t.split(' ');
  if (toks.every((k) => words.some((w) => w.startsWith(k)))) return 60;
  if (t.includes(qn)) return 45;
  if (toks.every((k) => words.some((w) => near(k, w) || w.startsWith(k)))) return 30;
  return 0;
}

export function searchAll(q: string, idx: IndexRow[], pins: Record<string, string> | null, limit = 10): Hit[] {
  const qn = norm(q); if (qn.length < 2) return [];
  if (/^\d+$/.test(qn)) {
    if (!pins) return [];
    const byKey = new Map(idx.map((r) => [r.key, r]));
    return Object.keys(pins).filter((p) => p.startsWith(qn)).slice(0, limit).map((p) => { const d = byKey.get(pins[p]); return { kind: 'pin' as const, label: `PIN ${p}`, sub: d ? `${d.district}, ${d.state}` : pins[p], to: `/diagnosis/${encodeURIComponent(pins[p])}?pin=${p}`, score: 100 }; });
  }
  const toks = qn.split(' ');
  const out: Hit[] = [];
  // states
  for (const [name, rows] of states(idx)) {
    const s = scoreText(name, qn, toks);
    if (s) out.push({ kind: 'state', label: name, sub: `State · ${rows.length} districts`, to: `/diagnosis/state/${stateSlug(name)}`, score: s + 5 });
  }
  // districts: match the name, or "district state" in any order ("chittoor andhra")
  for (const r of idx) {
    let s = scoreText(r.district, qn, toks);
    if (!s && toks.length > 1) {
      const full = norm(`${r.district} ${r.state}`), fw = full.split(' ');
      if (toks.every((k) => fw.some((w) => w.startsWith(k)))) s = 70;
      else {
        const dTok = toks.filter((k) => norm(r.district).split(' ').some((w) => w.startsWith(k) || near(k, w)));
        const sTok = toks.filter((k) => norm(r.state).split(' ').some((w) => w.startsWith(k)));
        if (dTok.length && dTok.length + sTok.length === toks.length) s = 55;
      }
    }
    if (s) out.push({ kind: 'district', label: r.district, sub: r.state, to: `/diagnosis/${encodeURIComponent(r.key)}`, score: s });
  }
  return out.sort((a, b) => b.score - a.score || (a.kind === b.kind ? a.label.localeCompare(b.label) : a.kind === 'state' ? -1 : 1)).slice(0, limit);
}

/**
 * Villages and localities (India Post directory). Loads only the file for the first letter typed.
 * "ravangla namchi" matches village Ravangla in district Namchi; typos of one or two letters are allowed.
 */
export async function searchVillages(q: string, limit = 8): Promise<Hit[]> {
  const qn = norm(q); if (qn.length < 2 || /^\d+$/.test(qn)) return [];
  const toks = qn.split(' '), rows = await villageApi.search(qn[0]);
  const out: Hit[] = [];
  for (const [name, pin, district, state, type] of rows) {
    let s = scoreText(name, qn, toks);
    if (!s && toks.length > 1) {
      // some words match the village name, the rest match the district or state
      const place = norm(`${district} ${state}`).split(' ');
      for (let k = toks.length - 1; k >= 1 && !s; k--) {
        const sn = scoreText(name, toks.slice(0, k).join(' '), toks.slice(0, k));
        if (sn && toks.slice(k).every((t) => place.some((w) => w.startsWith(t)))) s = Math.min(75, sn);
      }
    }
    if (!s) continue;
    const nn = norm(name); let pre = 0; while (pre < nn.length && pre < qn.length && nn[pre] === qn[pre]) pre++;
    out.push({ kind: 'village', label: name, sub: `PIN ${pin} · ${district}, ${state}${type === 'BO' ? '' : ' · locality'}`, to: `/village/${pin}/${encodeURIComponent(name)}`, score: s + Math.min(pre, 8) + (type === 'BO' ? 1 : 0) });
  }
  return out.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label)).slice(0, limit);
}
