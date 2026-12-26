import { Navigate } from 'react-router-dom';
import Loading, { EmptyState } from '@/components/ui/Loading';
import DataError from '@/components/ui/DataError';
import { useManifest, useStateData } from '@/hooks/useData';
import { sortCentres } from '@/data/aggregate';
import { firstAt, type Level } from '@/utils/routes';

/** Sends /district, /pincode etc. (no id) to the first entity of the largest state. */
export default function FirstRedirect({ level }: { level: Level }) {
  const manifest = useManifest();
  const first = manifest.data?.states[0];
  const state = useStateData(first?.code);

  if (manifest.error) return <DataError message={manifest.error} />;
  if (state.error) return <DataError message={state.error} />;
  if (manifest.data && !first) return <EmptyState title="No centres in the data" hint="Check the source file and run the data script again." />;
  if (first && state.data) return <Navigate to={firstAt(level, first.code, sortCentres(state.data.centres))} replace />;
  return <Loading />;
}
