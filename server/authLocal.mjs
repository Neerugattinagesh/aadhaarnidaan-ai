/**
 * Local login service for AadhaarNidaan AI.
 *
 * Runs inside the Vite dev/preview server (see vite.config.ts), so `npm run dev` is enough.
 * Accounts live in server/users.json (git-ignored) as scrypt password hashes, never in the browser bundle.
 * Add or change an account with:  npm run add-user -- name@dept.gov.in "Full Name" [Role]
 *
 * POST /api/auth/login     { email, password }        -> 200 { id, name, role, method } | 400 | 401 | 423 | 503
 * POST /api/auth/register  { name, email, password }  -> 201 { ok, email, role } | 400 | 403 | 409 | 429
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const USERS_FILE = path.join(HERE, 'users.json');
export const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const MAX_FAILS = 5, LOCK_MS = 15 * 60 * 1000;
const fails = new Map(); // email -> { n, until }

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return { salt, hash };
}
function verify(password, salt, hash) {
  const a = Buffer.from(hashPassword(password, salt).hash, 'hex'), b = Buffer.from(hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
export function readUsers() {
  try { return JSON.parse(fs.readFileSync(USERS_FILE, 'utf8')); } catch { return []; }
}

// ---- Sessions -------------------------------------------------------------------------------
// A signed, HttpOnly cookie: page scripts cannot read or forge it. The secret is created once in server/.session-secret.
const SECRET_FILE = path.join(HERE, '.session-secret');
// Without Remember me a session ends after AUTH_IDLE_MINUTES (default 15) without activity; the page renews it while in use.
const COOKIE = 'nidaan_session', REMEMBER_MS = 12 * 3600 * 1000;
const idleMs = () => Math.max(1, Number(process.env.AUTH_IDLE_MINUTES) || 15) * 60 * 1000;
function secret() {
  try { const s = fs.readFileSync(SECRET_FILE, 'utf8').trim(); if (s.length >= 32) return s; } catch { /* create below */ }
  const s = crypto.randomBytes(48).toString('hex'); fs.writeFileSync(SECRET_FILE, s); return s;
}
const b64 = (s) => Buffer.from(s).toString('base64url');
const sign = (data) => crypto.createHmac('sha256', secret()).update(data).digest('base64url');
function makeToken(email, ms, remember = false) { const body = b64(JSON.stringify({ e: email, x: Date.now() + ms, r: remember ? 1 : 0 })); return `${body}.${sign(body)}`; }
function readToken(req) {
  const m = (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(COOKIE + '='));
  if (!m) return null;
  const [body, sig] = m.slice(COOKIE.length + 1).split('.');
  if (!body || !sig) return null;
  const good = Buffer.from(sign(body)), got = Buffer.from(sig);
  if (good.length !== got.length || !crypto.timingSafeEqual(good, got)) return null;
  try { const p = JSON.parse(Buffer.from(body, 'base64url').toString()); return p.x > Date.now() ? p : null; } catch { return null; }
}
function setCookie(res, value, maxAgeMs) {
  const parts = [`${COOKIE}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Strict'];
  if (maxAgeMs === 0) parts.push('Max-Age=0'); else if (maxAgeMs) parts.push(`Max-Age=${Math.floor(maxAgeMs / 1000)}`);
  res.setHeader('Set-Cookie', parts.join('; '));
}
const publicUser = (u) => ({ id: u.email, name: u.name, role: u.role || 'Analyst', method: 'official' });

/** GET /api/auth/me -> 200 user | 401. The account must still exist in users.json. */
export function handleMe(req, res) {
  const t = readToken(req); const u = t && readUsers().find((x) => x.email.toLowerCase() === t.e);
  if (!u) { if (t) setCookie(res, '', 0); return send(res, 401, { error: 'Not signed in.' }); }
  if (!t.r) setCookie(res, makeToken(u.email.toLowerCase(), idleMs()), idleMs()); // activity: renew the idle window
  return send(res, 200, { ...publicUser(u), remember: !!t.r, idle_minutes: Math.round(idleMs() / 60000) });
}
/** POST /api/auth/logout -> 200, cookie cleared. */
export function handleLogout(_req, res) { setCookie(res, '', 0); return send(res, 200, { ok: true }); }

function send(res, status, body) {
  res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve) => {
    let s = ''; req.on('data', (c) => { s += c; if (s.length > 10_000) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(s || '{}')); } catch { resolve({}); } });
  });
}

export async function handleLogin(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' });
  const { email = '', password = '', remember = false } = await readBody(req);
  const e = String(email).trim().toLowerCase();
  if (!EMAIL_RE.test(e)) return send(res, 400, { error: 'Enter a valid email address, for example name@dept.gov.in.' });
  if (!password) return send(res, 400, { error: 'Enter your password.' });
  const users = readUsers();
  if (!users.length) return send(res, 503, { error: 'No accounts yet. Click "Create an account" below to register.' });
  const f = fails.get(e);
  if (f && f.until > Date.now()) return send(res, 423, { error: `Too many wrong attempts. Try again in ${Math.ceil((f.until - Date.now()) / 60000)} minutes.` });
  const u = users.find((x) => x.email.toLowerCase() === e);
  // Same work and same message whether or not the email exists, so the form does not reveal which emails have accounts.
  const ok = u ? verify(String(password), u.salt, u.hash) : (verify(String(password), 'x'.repeat(32), '0'.repeat(128)), false);
  if (!ok) {
    const expiredLock = f && f.until !== 0 && f.until <= Date.now();
    const n = (expiredLock ? 0 : f?.n ?? 0) + 1;
    fails.set(e, { n, until: n >= MAX_FAILS ? Date.now() + LOCK_MS : 0 });
    const left = MAX_FAILS - n;
    return send(res, 401, { error: left > 0 ? `Email or password is incorrect. ${left} attempt${left === 1 ? '' : 's'} left.` : 'Too many wrong attempts. This email is locked for 15 minutes.' });
  }
  fails.delete(e);
  // Remember me: 12 hours. Otherwise the session ends after the idle window (renewed by /api/auth/me while the page is in use).
  setCookie(res, remember ? makeToken(e, REMEMBER_MS, true) : makeToken(e, idleMs()), remember ? REMEMBER_MS : idleMs());
  return send(res, 200, publicUser(u));
}

// ---- Registration -------------------------------------------------------------------------
// Open by default. Optional .env settings:
//   AUTH_REGISTRATION=closed            only `npm run add-user` can create accounts
//   AUTH_ALLOWED_DOMAINS=gov.in,nic.in  only these email domains (and their sub-domains) may register
const regLog = new Map(); // ip -> [timestamps]
export function passwordProblem(pw) {
  if (pw.length < 8) return 'Password must be at least 8 characters.';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Password must include at least one letter and one number.';
  return null;
}
export async function handleRegister(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' });
  if ((process.env.AUTH_REGISTRATION || '').toLowerCase() === 'closed') return send(res, 403, { error: 'Self-registration is turned off. Ask your administrator for an account.' });
  const ip = req.socket?.remoteAddress || 'local', now = Date.now();
  const recent = (regLog.get(ip) || []).filter((t) => now - t < 3600_000);
  if (recent.length >= 10) return send(res, 429, { error: 'Too many registrations from this computer. Try again in an hour.' });
  const { name = '', email = '', password = '' } = await readBody(req);
  const n = String(name).trim().replace(/\s+/g, ' '), e = String(email).trim().toLowerCase(), pw = String(password);
  if (n.length < 2 || n.length > 80) return send(res, 400, { error: 'Enter your full name.' });
  if (!EMAIL_RE.test(e)) return send(res, 400, { error: 'Enter a valid email address, for example name@dept.gov.in.' });
  const allowed = (process.env.AUTH_ALLOWED_DOMAINS || '').split(',').map((d) => d.trim().toLowerCase()).filter(Boolean);
  const dom = e.split('@')[1];
  if (allowed.length && !allowed.some((d) => dom === d || dom.endsWith('.' + d))) return send(res, 403, { error: `Only these email domains can register: ${allowed.join(', ')}.` });
  const prob = passwordProblem(pw); if (prob) return send(res, 400, { error: prob });
  const users = readUsers();
  if (users.some((u) => u.email.toLowerCase() === e)) return send(res, 409, { error: 'An account with this email already exists. Sign in instead, or use Forgot Password.' });
  const { salt, hash } = hashPassword(pw);
  const role = users.length === 0 ? 'Administrator' : 'Analyst'; // the first account is the administrator
  users.push({ email: e, name: n, role, salt, hash, created: new Date().toISOString(), source: 'self-registration' });
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));
  regLog.set(ip, [...recent, now]);
  return send(res, 201, { ok: true, email: e, role });
}

/** Vite plugin: serves /api/auth/login in `npm run dev` and `npm run preview`, before the /api proxy. */
export function authPlugin() {
  // Must return nothing: Vite would call a returned function later as a post-middleware hook.
  const mount = (server) => {
    server.middlewares.use('/api/auth/login', (req, res) => { void handleLogin(req, res); });
    server.middlewares.use('/api/auth/register', (req, res) => { void handleRegister(req, res); });
    server.middlewares.use('/api/auth/me', (req, res) => { handleMe(req, res); });
    server.middlewares.use('/api/auth/logout', (req, res) => { handleLogout(req, res); });
  };
  return { name: 'aadhaarnidaan-local-auth', configureServer: mount, configurePreviewServer: mount };
}
