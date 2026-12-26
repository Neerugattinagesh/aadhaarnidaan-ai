import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AuthUser } from '@/types';
import { authenticate, clearUser, fetchSession, logoutSession } from '@/services/auth';

interface AuthContextValue {
  user: AuthUser | null;
  /** true until the login service has said whether this browser has a valid session */
  checking: boolean;
  /** why the user was signed out (shown on the login page), if not by their own choice */
  notice: string | null;
  login: (id: string, password: string, remember: boolean) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * The signed-in user comes only from the login service (an HttpOnly session cookie checked by /api/auth/me),
 * never from browser storage, so nobody gets in by editing localStorage or by an old saved session.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checking, setChecking] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const lastActive = useRef(Date.now()), lastPing = useRef(Date.now());

  useEffect(() => {
    clearUser(); // remove sessions saved by older versions of the app
    let live = true;
    fetchSession().then((u) => live && setUser(u)).finally(() => live && setChecking(false));
    return () => { live = false; };
  }, []);

  // While signed in: renew the session when the person is active, and check it when they come back to the tab.
  // Without Remember me the server ends a session after 15 minutes without activity (AUTH_IDLE_MINUTES).
  useEffect(() => {
    if (!user) return;
    const mark = () => { lastActive.current = Date.now(); };
    const verify = async () => {
      lastPing.current = Date.now();
      const u = await fetchSession();
      if (!u) { setUser(null); setNotice('You were signed out after a period without activity. Please sign in again.'); }
    };
    const tick = () => {
      const now = Date.now();
      if (now - lastActive.current < 5 * 60_000 && now - lastPing.current > 4 * 60_000) void verify();
    };
    const onVisible = () => { if (document.visibilityState === 'visible') { mark(); void verify(); } };
    const events = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'] as const;
    events.forEach((e) => window.addEventListener(e, mark, { passive: true }));
    document.addEventListener('visibilitychange', onVisible);
    const id = window.setInterval(tick, 60_000);
    return () => { events.forEach((e) => window.removeEventListener(e, mark)); document.removeEventListener('visibilitychange', onVisible); window.clearInterval(id); };
  }, [user]);

  const login = useCallback(async (id: string, password: string, remember: boolean) => {
    setUser(await authenticate(id, password, remember));
    setNotice(null); lastActive.current = Date.now(); lastPing.current = Date.now();
  }, []);

  const logout = useCallback(async () => {
    setUser(null);
    await logoutSession();
  }, []);

  const value = useMemo(() => ({ user, checking, notice, login, logout }), [user, checking, notice, login, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
