import { useEffect } from 'react';
import { loadIndex, loadNational, useAppDispatch, useAppSelector } from '@/store';

/** Same shape as useAsync: { data, loading, error }, but the data is fetched once and kept in the Redux store. */
function shape<T>(s: { data?: T; status: string; error?: string }) {
  return { data: s.data, loading: s.status === 'idle' || s.status === 'loading', error: s.error ?? null };
}

export function useIndex() {
  const d = useAppDispatch();
  const s = useAppSelector((x) => x.diagnosis.index);
  useEffect(() => { if (s.status === 'idle' || s.status === 'error') void d(loadIndex()); }, [d, s.status]);
  return shape(s);
}

export function useNational() {
  const d = useAppDispatch();
  const s = useAppSelector((x) => x.diagnosis.national);
  useEffect(() => { if (s.status === 'idle' || s.status === 'error') void d(loadNational()); }, [d, s.status]);
  return shape(s);
}
