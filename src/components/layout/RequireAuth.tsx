import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import Loading from '@/components/ui/Loading';

export default function RequireAuth() {
  const { user, checking } = useAuth();
  const location = useLocation();
  if (checking) return <div className="min-h-screen bg-sky-50"><Loading label="Checking your sign-in" /></div>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <Outlet />;
}
