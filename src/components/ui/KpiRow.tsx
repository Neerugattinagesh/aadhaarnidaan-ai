import type { ReactNode } from 'react';

export default function KpiRow({ children }: { children: ReactNode }) {
  return <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">{children}</div>;
}
