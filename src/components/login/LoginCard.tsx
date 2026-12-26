import { useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowRight, Eye, EyeOff, HelpCircle, Info, Loader2, Lock, ShieldCheck, User } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { EMAIL_RE } from '@/services/auth';
import RegisterForm from './RegisterForm';

type Tab = 'official' | 'sso';
const SSO_MSG = 'Government SSO is not connected yet. Sign in with your official email and password, or create an account.';

export default function LoginCard() {
  const { login, notice } = useAuth();
  const navigate = useNavigate();
  const location = useLocation() as { state?: { from?: string } };
  const redirectTo = location.state?.from ?? '/diagnosis';

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [tab, setTab] = useState<Tab>('official');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [formError, setFormError] = useState('');
  const [info, setInfo] = useState('');
  const [loading, setLoading] = useState(false);

  const validate = () => {
    const e: typeof errors = {};
    const v = email.trim();
    if (!v) e.email = 'Enter your official email.';
    else if (!EMAIL_RE.test(v)) e.email = 'Enter a valid email address, for example name@dept.gov.in.';
    if (!password) e.password = 'Enter your password.';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(''); setInfo('');
    if (tab === 'sso') { setInfo(SSO_MSG); return; }
    if (!validate()) return;
    setLoading(true);
    try {
      await login(email.trim(), password, remember);
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Sign-in failed. Try again.');
      setPassword('');
    } finally {
      setLoading(false);
    }
  };

  const tabBtn = (key: Tab, label: string) => (
    <button key={key} type="button" role="tab" aria-selected={tab === key}
      onClick={() => { setTab(key); setFormError(''); setInfo(''); }}
      className={`h-11 text-[15px] font-semibold transition ${tab === key ? 'rounded-lg bg-gradient-to-b from-[#0B5CB8] to-[#0A3F8F] text-white shadow' : 'text-[#0A2F6B] hover:bg-sky-100/60'}`}>
      {label}
    </button>
  );

  return (
    <div className="w-full max-w-[600px] rounded-[26px] bg-white px-6 pb-6 pt-6 shadow-[0_20px_60px_-15px_rgba(10,47,107,0.35)] sm:px-10 sm:pt-7">
      <img src="/assets/logo-login.png" alt="AadhaarNidaan AI. Diagnose. Predict. Explain. Recommend." className="mx-auto h-auto w-[360px] max-w-full mix-blend-multiply" />

      <div className="mb-6 mt-3 flex items-center gap-3 text-[11px] font-medium tracking-[0.28em] text-[#0A2F6B]">
        <span className="h-px flex-1 bg-[#0A2F6B]/50" />
        <span className="whitespace-nowrap">FOR A MORE ACCESSIBLE AADHAAR SEVA</span>
        <span className="h-px flex-1 bg-[#0A2F6B]/50" />
      </div>

      {mode === 'register' ? (
        <RegisterForm
          onCancel={() => { setMode('login'); setFormError(''); setInfo(''); }}
          onDone={(em, role) => { setMode('login'); setTab('official'); setEmail(em); setPassword(''); setErrors({}); setFormError(''); setInfo(`Account created${role === 'Administrator' ? ' (you are the administrator)' : ''}. Sign in with your email and new password.`); }}
        />
      ) : (<>
      <div role="tablist" aria-label="Login method" className="mb-5 grid grid-cols-2 rounded-xl border border-sky-200 bg-sky-50/70 p-0.5">
        {tabBtn('official', 'Official Login')}
        {tabBtn('sso', 'Government SSO')}
      </div>

      <form onSubmit={onSubmit} noValidate>
        {formError && (
          <div role="alert" className="mb-4 flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden /> {formError}
          </div>
        )}
        {notice && !info && !formError && (
          <div role="status" className="mb-4 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
            <Info size={16} className="mt-0.5 shrink-0" aria-hidden /> {notice}
          </div>
        )}
        {info && (
          <div role="status" className="mb-4 flex items-start gap-2 rounded-lg bg-sky-50 px-3 py-2 text-sm text-[#0A2F6B]">
            <Info size={16} className="mt-0.5 shrink-0" aria-hidden /> {info}
          </div>
        )}

        {tab === 'official' ? (
          <>
            <label htmlFor="official-email" className="mb-1.5 block text-[15px] font-semibold text-[#0A2F6B]">Official ID / Email</label>
            <div className={`flex h-[52px] items-center gap-3 rounded-xl border bg-white px-4 focus-within:ring-2 focus-within:ring-sky-300 ${errors.email ? 'border-red-400' : 'border-sky-200'}`}>
              <User size={20} className="shrink-0 text-[#0A2F6B]" aria-hidden />
              <input id="official-email" type="email" inputMode="email" autoComplete="username" value={email}
                onChange={(e) => { setEmail(e.target.value); if (errors.email) setErrors((x) => ({ ...x, email: undefined })); }}
                onBlur={() => { const v = email.trim(); if (v && !EMAIL_RE.test(v)) setErrors((x) => ({ ...x, email: 'Enter a valid email address, for example name@dept.gov.in.' })); }}
                placeholder="Enter your official email" aria-invalid={!!errors.email} aria-describedby={errors.email ? 'email-err' : undefined}
                className="w-full bg-transparent text-[15px] outline-none placeholder:text-slate-400" />
            </div>
            {errors.email && <p id="email-err" className="mt-1 text-xs text-red-600">{errors.email}</p>}

            <label htmlFor="password" className="mb-1.5 mt-4 block text-[15px] font-semibold text-[#0A2F6B]">Password</label>
            <div className={`flex h-[52px] items-center gap-3 rounded-xl border bg-white px-4 focus-within:ring-2 focus-within:ring-sky-300 ${errors.password ? 'border-red-400' : 'border-sky-200'}`}>
              <Lock size={20} className="shrink-0 text-[#0A2F6B]" aria-hidden />
              <input id="password" type={showPw ? 'text' : 'password'} autoComplete="current-password" value={password}
                onChange={(e) => { setPassword(e.target.value); if (errors.password) setErrors((x) => ({ ...x, password: undefined })); }}
                placeholder="Enter your password" aria-invalid={!!errors.password} aria-describedby={errors.password ? 'pw-err' : undefined}
                className="w-full bg-transparent text-[15px] outline-none placeholder:text-slate-400" />
              <button type="button" onClick={() => setShowPw((v) => !v)} aria-label={showPw ? 'Hide password' : 'Show password'} className="text-[#0A2F6B]">
                {showPw ? <EyeOff size={20} /> : <Eye size={20} />}
              </button>
            </div>
            {errors.password && <p id="pw-err" className="mt-1 text-xs text-red-600">{errors.password}</p>}

            <div className="mb-5 mt-4 flex items-center justify-between text-[15px]">
              <label className="flex cursor-pointer items-center gap-2 text-slate-800">
                <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="h-5 w-5 rounded accent-[#0B5CB8]" />
                <span title="Stay signed in for 12 hours. Unticked: signed out after 15 minutes without activity.">Remember me</span>
              </label>
              <button type="button" onClick={() => setInfo('Ask your administrator to reset your password (npm run add-user with your email).')} className="font-medium text-[#0B66C3] hover:underline">Forgot Password?</button>
            </div>
          </>
        ) : (
          <div className="mb-5 flex items-start gap-3 rounded-xl bg-sky-50 p-4 text-sm text-slate-700">
            <ShieldCheck className="mt-0.5 shrink-0 text-[#0B5CB8]" size={20} aria-hidden />
            <p>Single sign-on with your department account will appear here once it is connected. Until then, use Official Login.</p>
          </div>
        )}

        <button type="submit" disabled={loading}
          className="flex h-[56px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-[#0B5CB8] to-[#0A3F8F] text-xl font-semibold text-white shadow-lg transition hover:brightness-110 disabled:cursor-wait disabled:opacity-80">
          {loading ? <><Loader2 className="animate-spin" size={20} aria-hidden /> Signing in</> : tab === 'official' ? <>Login <ArrowRight size={22} aria-hidden /></> : <>Continue with SSO <ArrowRight size={22} aria-hidden /></>}
        </button>
      </form>

      {tab === 'official' && (
        <p className="mt-3 text-center text-[15px] text-slate-600">
          New user?{' '}
          <button type="button" onClick={() => { setMode('register'); setFormError(''); setInfo(''); }} className="font-semibold text-[#0B66C3] hover:underline">Create an account</button>
        </p>
      )}

      {tab === 'official' && (
        <>
          <div className="my-4 flex items-center gap-4 text-sm text-slate-500">
            <span className="h-px flex-1 bg-sky-200" /> OR <span className="h-px flex-1 bg-sky-200" />
          </div>
          <button type="button" disabled={loading} onClick={() => { setFormError(''); setInfo(SSO_MSG); }}
            className="flex h-[60px] w-full items-center justify-center gap-3 rounded-xl border-2 border-[#0A3F8F] bg-white text-lg font-semibold text-[#0A2F6B] transition hover:bg-sky-50 disabled:opacity-70">
            <img src="/assets/emblem.png" alt="" className="h-9 w-auto mix-blend-multiply" />
            Continue with Government SSO
          </button>
        </>
      )}

      <div className="mt-5 flex items-center justify-between text-[15px] font-medium text-[#0B66C3]">
        <button type="button" onClick={() => setInfo('Two-factor authentication is not set up yet; accounts use a password only.')} className="flex items-center gap-2 hover:underline">
          <ShieldCheck size={22} aria-hidden /> Two-Factor Authentication
        </button>
        <button type="button" onClick={() => setInfo('For an account or password reset, contact your administrator.')} className="flex items-center gap-2 hover:underline">
          <HelpCircle size={22} aria-hidden /> Need Help?
        </button>
      </div>
      </>)}
    </div>
  );
}
