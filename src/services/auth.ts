import type { AuthUser } from '@/types';

/**
 * AUTHENTICATION
 * The email and password are checked by the local login service (server/authLocal.mjs), which runs inside
 * `npm run dev` / `npm run preview` and compares against hashed passwords in server/users.json.
 * Add accounts with:  npm run add-user -- name@dept.gov.in "Full Name"
 * Government SSO is not connected, so it never signs anyone in.
 */
const STORAGE_KEY = 'nidaan.session.v3'; // new key: sessions from the old "accept anything" login are ignored
const OLD_KEYS = ['nidaan.user', 'nidaan.session.v2'];
const REMEMBER_HOURS = 12;

export const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

export async function authenticate(email: string, password: string, remember = false): Promise<AuthUser> {
  if (!EMAIL_RE.test(email)) throw new Error('Enter a valid email address, for example name@dept.gov.in.');
  let res: Response;
  try {
    res = await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, remember }), credentials: 'same-origin' });
  } catch {
    throw new Error('Cannot reach the login service. Start the app with "npm run dev" and try again.');
  }
  let body: { error?: string } & Partial<AuthUser> = {};
  try { body = await res.json(); } catch { /* not JSON */ }
  if (res.ok && body.id) return { id: body.id, name: body.name ?? body.id, role: body.role ?? 'Analyst', method: 'official' };
  if (res.status === 404 || (!body.error && res.status >= 500)) throw new Error('The login service is not running. Restart the app with "npm run dev".');
  throw new Error(body.error ?? 'Sign-in failed. Try again.');
}

export async function authenticateSSO(): Promise<AuthUser> {
  throw new Error('Government SSO is not connected yet. Sign in with your official email and password.');
}

export function saveUser(user: AuthUser, remember: boolean) {
  const store = remember ? localStorage : sessionStorage;
  try {
    store.setItem(STORAGE_KEY, JSON.stringify({ ...user, _exp: remember ? Date.now() + REMEMBER_HOURS * 3600_000 : null }));
  } catch {
    /* storage unavailable */
  }
}

export function loadUser(): AuthUser | null {
  try {
    OLD_KEYS.forEach((k) => { localStorage.removeItem(k); sessionStorage.removeItem(k); });
    const raw = sessionStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const { _exp, ...u } = JSON.parse(raw) as AuthUser & { _exp?: number | null };
    if (_exp && Date.now() > _exp) { clearUser(); return null; }
    if (!u.id || !EMAIL_RE.test(u.id)) { clearUser(); return null; }
    return u as AuthUser;
  } catch {
    return null;
  }
}

export function clearUser() {
  try {
    [STORAGE_KEY, ...OLD_KEYS].forEach((k) => { localStorage.removeItem(k); sessionStorage.removeItem(k); });
  } catch {
    /* ignore */
  }
}

/** Create an account through the local login service. Returns the stored email. */
export async function register(name: string, email: string, password: string): Promise<{ email: string; role: string }> {
  let res: Response;
  try {
    res = await fetch('/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, email, password }) });
  } catch {
    throw new Error('Cannot reach the login service. Start the app with "npm run dev" and try again.');
  }
  let body: { error?: string; email?: string; role?: string } = {};
  try { body = await res.json(); } catch { /* not JSON */ }
  if (res.ok && body.email) return { email: body.email, role: body.role ?? 'Analyst' };
  if (res.status === 404 || (!body.error && res.status >= 500)) throw new Error('The login service is not running. Restart the app with "npm run dev".');
  throw new Error(body.error ?? 'Registration failed. Try again.');
}

/** Asks the login service whether this browser has a valid session. Returns the user, or null. */
export async function fetchSession(): Promise<AuthUser | null> {
  try {
    const res = await fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store' });
    if (!res.ok) return null;
    const b = (await res.json()) as Partial<AuthUser>;
    return b.id ? { id: b.id, name: b.name ?? b.id, role: b.role ?? 'Analyst', method: 'official' } : null;
  } catch {
    return null;
  }
}

/** Ends the session on the login service (clears the HttpOnly cookie). */
export async function logoutSession(): Promise<void> {
  try { await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }); } catch { /* offline: the cookie expires anyway */ }
  clearUser();
}
