/**
 * ILLUSTRATIVE figures shown on the home page hero (same as the design mock-up).
 * They are not computed from real data. Replace them with values from your forecast service,
 * or delete the stat cards in src/components/home/HomeHero.tsx.
 */
export const HOME_STATS = {
  enrolmentGrowth: { value: '+18%', caption: 'Projected Increase' },
  highRiskAreas: { value: '12', caption: 'Districts Identified' },
  serviceDemand: { value: '+24%', caption: 'Expected Increase' },
};

/** Real figures for the home page hero, computed from the built district files (public/data/diagnosis). */
import { useEffect, useState } from 'react';
import { diagnosisApi } from '@/services/diagnosisApi';
import { monthLabel } from '@/components/diagnosis/bits';

export interface HomeLive {
  demand: { pct: number; month: string; districts: number } | null;
  priority: { n: number; critical: number; high: number; ranked: number };
  review: { n: number; watch: number };
  series: { month: string; total: number }[];
  builtMonth: string;
}

export function useHomeStats(): HomeLive | null {
  const [v, setV] = useState<HomeLive | null>(null);
  useEffect(() => {
    let live = true;
    Promise.all([diagnosisApi.national(), diagnosisApi.forecasts(), diagnosisApi.enrolmentReview()]).then(([nat, fc, er]) => {
      if (!live) return;
      const trunc = new Set<string>(nat.truncated_states ?? []);
      // District forecasts for the next month against each district's last-three-month mean; truncated states are left out (their counts are lower bounds).
      const ok = fc.filter((f) => !trunc.has(f.state) && f.next_month != null && f.change_pct != null) as (typeof fc[number] & { next_month: number })[];
      const next = ok.reduce((a, f) => a + f.next_month, 0), base = ok.reduce((a, f) => a + f.next_month / (1 + f.change_pct / 100), 0);
      const partial = new Set<string>(nat.partial_months ?? []);
      const series = ((nat as any).trend?.series ?? []).filter((r: any) => !partial.has(r.month) && r.total_updates != null).slice(-7).map((r: any) => ({ month: r.month, total: r.total_updates }));
      setV({
        demand: ok.length && base ? { pct: (next / base - 1) * 100, month: (nat.future_months ?? [])[0] ?? '', districts: ok.length } : null,
        priority: { n: (nat.tiers.CRITICAL ?? 0) + (nat.tiers.HIGH ?? 0), critical: nat.tiers.CRITICAL ?? 0, high: nat.tiers.HIGH ?? 0, ranked: nat.ranked },
        review: { n: er.filter((r) => r.level === 'REVIEW').length, watch: er.filter((r) => r.level === 'WATCH').length },
        series, builtMonth: monthLabel(((nat.months ?? []).filter((m: string) => !partial.has(m)).slice(-1)[0]) ?? ''),
      });
    }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  return v;
}

/** Replace with a real address before publishing. */
export const CONTACT_EMAIL = 'contact@example.com';
