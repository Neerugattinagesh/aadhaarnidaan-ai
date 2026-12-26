import { Navigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import LoginCard from '@/components/login/LoginCard';

/** Login screen: the plaza scene fills the page (building on the left), the sign-in card sits on the right. */
export default function LoginPage() {
  const { user, checking } = useAuth();
  if (!checking && user) return <Navigate to="/diagnosis" replace />;

  return (
    <div className="relative min-h-screen overflow-hidden bg-sky-100">
      {/* Scene, mirrored so the domed building sits on the left and the card does not cover it */}
      <div aria-hidden className="absolute inset-0 -scale-x-100 bg-cover bg-center" style={{ backgroundImage: "url('/assets/bg-plaza.jpg')" }} />
      {/* Light wash on the right so the card edge reads cleanly */}
      <div aria-hidden className="absolute inset-0 bg-gradient-to-r from-transparent via-white/5 to-white/30" />
      <main className="relative flex min-h-screen items-center justify-center px-4 py-8 lg:justify-end lg:px-[4.5vw]">
        <LoginCard />
      </main>
    </div>
  );
}
