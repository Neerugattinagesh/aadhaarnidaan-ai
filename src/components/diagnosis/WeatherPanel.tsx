import { useMemo } from 'react';
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useAsync } from '@/hooks/useAsync';
import { diagnosisApi } from '@/services/diagnosisApi';
import { Caveat, Pending, monthLabel } from './bits';

/** Rainfall and maximum temperature for the district against the same month in other years (Open-Meteo / ERA5, loaded by scripts/fetch-weather.py). */
export default function WeatherPanel({ dk }: { dk: string }) {
  const w = useAsync(() => diagnosisApi.weather(), []);
  const view = useMemo(() => {
    const row = w.data?.rows.find((r) => r.key === dk); if (!w.data || !row) return null;
    const ms = w.data.months;
    const normal = (arr: (number | null)[], i: number) => { const v = ms.map((m, j) => (j !== i && m.slice(5) === ms[i].slice(5) ? arr[j] : null)).filter((x): x is number => x != null); return v.length >= 3 ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    const pts = ms.map((m, i) => ({ m, label: `${monthLabel(m).slice(0, 3)} ${m.slice(2, 4)}`, rain: row.p[i], rainN: normal(row.p, i), tmax: row.t[i], tmaxN: normal(row.t, i) })).slice(-24);
    const wet = pts.filter((p) => p.rain != null && p.rainN != null && p.rainN > 20).map((p) => ({ ...p, ratio: p.rain! / p.rainN! })).sort((a, b) => b.ratio - a.ratio)[0];
    return { pts, wet };
  }, [w.data, dk]);

  return (
    <section id="weather" className="panel mb-5 scroll-mt-24">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-semibold">Weather</h2><span className="chip bg-sky-50 text-brand">Open-Meteo · ERA5 · monthly</span></div>
      {w.loading ? <p className="text-sm text-slate-500">Loading weather…</p>
        : w.error || !w.data ? <Pending title="Weather data is not loaded yet">On a computer with internet, run <code className="rounded bg-slate-100 px-1">npm run weather</code> in the project folder, then refresh. It downloads open weather data for every district. Until then the Evidence Agent treats weather as missing evidence and never assumes it.</Pending>
        : !view ? <Pending title="No weather values for this district">This district has no location in the data, so no weather point could be requested.</Pending>
        : (
          <>
            <div className="grid gap-5 lg:grid-cols-2">
              <div><p className="mb-1 text-sm font-medium">Rainfall (mm per month)</p>
                <div style={{ height: 230 }} role="img" aria-label="Monthly rainfall against the same-month average"><ResponsiveContainer width="100%" height="100%"><ComposedChart data={view.pts} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2EEF9" /><XAxis dataKey="label" tick={{ fontSize: 10 }} interval={1} /><YAxis tick={{ fontSize: 10 }} /><Tooltip formatter={(v: any) => (v == null ? 'n/a' : `${Number(v).toFixed(0)} mm`)} /><Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="rain" name="Rainfall" fill="#12B5FF" /><Line dataKey="rainN" name="Same month, other years" stroke="#0A2A5E" strokeDasharray="4 3" dot={false} connectNulls /></ComposedChart></ResponsiveContainer></div></div>
              <div><p className="mb-1 text-sm font-medium">Average daily maximum temperature (°C)</p>
                <div style={{ height: 230 }} role="img" aria-label="Monthly maximum temperature against the same-month average"><ResponsiveContainer width="100%" height="100%"><ComposedChart data={view.pts} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2EEF9" /><XAxis dataKey="label" tick={{ fontSize: 10 }} interval={1} /><YAxis tick={{ fontSize: 10 }} domain={['auto', 'auto']} /><Tooltip formatter={(v: any) => (v == null ? 'n/a' : `${Number(v).toFixed(1)} °C`)} /><Legend wrapperStyle={{ fontSize: 11 }} />
                  <Line dataKey="tmax" name="Max temperature" stroke="#F28C28" strokeWidth={2} dot={false} connectNulls /><Line dataKey="tmaxN" name="Same month, other years" stroke="#0A2A5E" strokeDasharray="4 3" dot={false} connectNulls /></ComposedChart></ResponsiveContainer></div></div>
            </div>
            <div className="mt-3 space-y-2">
              {view.wet && <p className="text-sm">Wettest month against its usual: <strong>{monthLabel(view.wet.m)}</strong> with {view.wet.rain!.toFixed(0)} mm, {view.wet.ratio.toFixed(1)}× the same-month average of {view.wet.rainN!.toFixed(0)} mm.</p>}
              <Caveat>Weather is a point value at the district's median school location, not an area average. A wet or hot month is a possible reason for a drop in updates, not proof; the Evidence Agent weighs it with other evidence. Data: Open-Meteo.com (CC BY 4.0), last built {w.data.built.slice(0, 10)}.</Caveat>
            </div>
          </>
        )}
    </section>
  );
}
