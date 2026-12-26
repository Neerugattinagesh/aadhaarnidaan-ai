import { useState, type FormEvent, type ReactNode } from 'react';
import { AlertCircle, ArrowLeft, Check, Eye, EyeOff, Loader2, Lock, Mail, User, UserPlus } from 'lucide-react';
import { EMAIL_RE, register } from '@/services/auth';

/** Create-account form shown inside the login card. On success it hands the email back so the user can sign in. */
export default function RegisterForm({ onDone, onCancel }: { onDone: (email: string, role: string) => void; onCancel: () => void }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [show, setShow] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [loading, setLoading] = useState(false);

  const rules = [
    { ok: pw.length >= 8, text: 'At least 8 characters' },
    { ok: /[A-Za-z]/.test(pw), text: 'A letter' },
    { ok: /\d/.test(pw), text: 'A number' },
  ];

  const validate = () => {
    const e: Record<string, string> = {};
    if (name.trim().length < 2) e.name = 'Enter your full name.';
    if (!EMAIL_RE.test(email.trim())) e.email = 'Enter a valid email address, for example name@dept.gov.in.';
    if (!rules.every((r) => r.ok)) e.pw = 'Password must be at least 8 characters with a letter and a number.';
    if (pw2 !== pw) e.pw2 = 'The two passwords do not match.';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const onSubmit = async (ev: FormEvent) => {
    ev.preventDefault(); setFormError('');
    if (!validate()) return;
    setLoading(true);
    try {
      const r = await register(name.trim(), email.trim(), pw);
      onDone(r.email, r.role);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Registration failed. Try again.');
    } finally {
      setLoading(false);
    }
  };

  const field = (id: string, label: string, icon: ReactNode, input: ReactNode, err?: string, extra?: ReactNode) => (
    <div className="mb-3.5">
      <label htmlFor={id} className="mb-1.5 block text-[15px] font-semibold text-[#0A2F6B]">{label}</label>
      <div className={`flex h-[50px] items-center gap-3 rounded-xl border bg-white px-4 focus-within:ring-2 focus-within:ring-sky-300 ${err ? 'border-red-400' : 'border-sky-200'}`}>
        {icon}{input}{extra}
      </div>
      {err && <p className="mt-1 text-xs text-red-600">{err}</p>}
    </div>
  );
  const cls = 'w-full bg-transparent text-[15px] outline-none placeholder:text-slate-400';

  return (
    <form onSubmit={onSubmit} noValidate>
      <h2 className="mb-1 text-center text-xl font-bold text-[#0A2F6B]">Create an account</h2>
      <p className="mb-4 text-center text-sm text-slate-500">Register once, then sign in with your email and password.</p>
      {formError && (
        <div role="alert" className="mb-4 flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden /> {formError}
        </div>
      )}
      {field('reg-name', 'Full name', <User size={20} className="shrink-0 text-[#0A2F6B]" aria-hidden />,
        <input id="reg-name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Enter your full name" className={cls} />, errors.name)}
      {field('reg-email', 'Official email', <Mail size={20} className="shrink-0 text-[#0A2F6B]" aria-hidden />,
        <input id="reg-email" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@dept.gov.in" className={cls} />, errors.email)}
      {field('reg-pw', 'Password', <Lock size={20} className="shrink-0 text-[#0A2F6B]" aria-hidden />,
        <input id="reg-pw" type={show ? 'text' : 'password'} autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Create a password" className={cls} />, errors.pw,
        <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide password' : 'Show password'} className="text-[#0A2F6B]">{show ? <EyeOff size={20} /> : <Eye size={20} />}</button>)}
      <ul className="-mt-2 mb-3.5 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {rules.map((r) => <li key={r.text} className={`flex items-center gap-1 ${r.ok ? 'text-emerald-600' : 'text-slate-400'}`}><Check size={13} aria-hidden />{r.text}</li>)}
      </ul>
      {field('reg-pw2', 'Confirm password', <Lock size={20} className="shrink-0 text-[#0A2F6B]" aria-hidden />,
        <input id="reg-pw2" type={show ? 'text' : 'password'} autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} placeholder="Type the password again" className={cls} />, errors.pw2)}

      <button type="submit" disabled={loading}
        className="mt-1 flex h-[54px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-[#0B5CB8] to-[#0A3F8F] text-lg font-semibold text-white shadow-lg transition hover:brightness-110 disabled:cursor-wait disabled:opacity-80">
        {loading ? <><Loader2 className="animate-spin" size={20} aria-hidden /> Creating account</> : <><UserPlus size={20} aria-hidden /> Register</>}
      </button>
      <button type="button" onClick={onCancel} className="mx-auto mt-4 flex items-center gap-1.5 text-[15px] font-medium text-[#0B66C3] hover:underline">
        <ArrowLeft size={16} aria-hidden /> Already have an account? Sign in
      </button>
    </form>
  );
}
