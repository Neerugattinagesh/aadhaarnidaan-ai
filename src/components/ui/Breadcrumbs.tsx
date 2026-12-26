import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';

export interface Crumb {
  label: string;
  to?: string;
}

export default function Breadcrumbs({ items }: { items: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-1 flex flex-wrap items-center gap-1 text-xs text-slate-500">
      {items.map((c, i) => (
        <span key={`${c.label}-${i}`} className="flex items-center gap-1">
          {i > 0 && <ChevronRight size={12} aria-hidden />}
          {c.to ? (
            <Link to={c.to} className="hover:text-brand hover:underline">
              {c.label}
            </Link>
          ) : (
            <span className="font-medium text-brand-navy">{c.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}
