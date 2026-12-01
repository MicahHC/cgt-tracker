import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

type Mode = 'signin' | 'signup' | 'reset' | 'sent' | 'confirm';

const input = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-teal-700 focus:outline-none focus:ring-1 focus:ring-teal-700';
const primary = 'flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-teal-800 px-4 text-sm font-medium text-white transition-colors hover:bg-teal-900 disabled:opacity-50';

function Shell({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center text-[17px] font-medium tracking-[-0.01em] text-slate-900">
          <span className="text-teal-800">PFM</span> Trial Tracker
        </div>
        <div className="rounded-2xl border border-slate-900/[0.08] bg-white p-8">
          <h1 className="text-2xl font-medium tracking-[-0.02em] text-slate-900">{title}</h1>
          <p className="mt-1 text-sm text-slate-500">{subtitle}</p>
          <div className="mt-6">{children}</div>
        </div>
      </div>
    </div>
  );
}

export function Login() {
  const { signIn, signUp, sendPasswordReset } = useAuth();
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    if (mode === 'signup' && password.length < 10) { setLoading(false); setError('Use at least 10 characters for the password'); return; }
    const result = mode === 'signin' ? await signIn(email, password) : mode === 'signup' ? await signUp(email, password, name) : await sendPasswordReset(email);
    setLoading(false);
    if (result.error) setError(result.error.message);
    else if (mode === 'reset') setMode('sent');
    else if (mode === 'signup') setMode('confirm');
  }

  if (mode === 'confirm') {
    return (
      <Shell title="Confirm your email" subtitle={`We sent a confirmation link to ${email}. Open it to finish creating your account, then sign in.`}>
        <button onClick={() => { setMode('signin'); setPassword(''); }} className="text-sm text-teal-800 hover:text-teal-900">Back to sign in</button>
      </Shell>
    );
  }

  if (mode === 'sent') {
    return (
      <Shell title="Check your email" subtitle={`If ${email} has an account, a link to set a new password is on its way`}>
        <button onClick={() => { setMode('signin'); setPassword(''); }} className="text-sm text-teal-800 hover:text-teal-900">Back to sign in</button>
      </Shell>
    );
  }

  return (
    <Shell title={mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create an account' : 'Reset password'} subtitle={mode === 'signin' ? 'Clinical trial activity across cell, gene and targeted therapies' : mode === 'signup' ? 'For Precision for Medicine and Supreme email addresses' : 'We will email you a link to choose a new password'}>
      <form onSubmit={submit} className="space-y-4">
        {mode === 'signup' && (
          <label className="block">
            <span className="mb-1.5 block text-sm text-slate-700">Name</span>
            <input id="signup-name" type="text" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required className={input} />
          </label>
        )}
        <label className="block">
          <span className="mb-1.5 block text-sm text-slate-700">Email</span>
          <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required className={input} />
        </label>
        {mode === 'signup' && (
          <label className="block">
            <span className="mb-1.5 block text-sm text-slate-700">Password</span>
            <input id="signup-password" type="password" autoComplete="new-password" minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} required className={input} />
            <span className="mt-1 block text-xs text-slate-500">At least 10 characters</span>
          </label>
        )}
        {mode === 'signin' && (
          <label className="block">
            <span className="mb-1.5 flex items-baseline justify-between text-sm text-slate-700">
              Password
              <button type="button" onClick={() => { setMode('reset'); setError(null); }} className="text-xs text-slate-500 hover:text-teal-800">Forgot password</button>
            </span>
            <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required className={input} />
          </label>
        )}
        {error && <p role="alert" className="rounded-lg border border-red-700/20 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
        <button type="submit" disabled={loading} className={primary}>
          {loading && <Loader2 className="h-4 w-4 animate-spin" />}
          {mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Send reset link'}
        </button>
        {(mode === 'reset' || mode === 'signup') && <button type="button" onClick={() => { setMode('signin'); setError(null); }} className="w-full text-center text-sm text-slate-500 hover:text-teal-800">Back to sign in</button>}
      </form>
      {mode === 'signin' && <p className="mt-6 text-center text-sm text-slate-600">New here? <button type="button" onClick={() => { setMode('signup'); setError(null); setPassword(''); }} className="font-medium text-teal-800 hover:text-teal-900">Create an account</button><span className="mt-1 block text-xs text-slate-500">With a Precision for Medicine or Supreme email</span></p>}
    </Shell>
  );
}

// Shown after following an invite or password-reset link.
export function SetPassword() {
  const { setPassword, user } = useAuth();
  const [pw, setPw] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pw.length < 10) { setError('Use at least 10 characters'); return; }
    if (pw !== confirm) { setError('The two passwords do not match'); return; }
    setError(null);
    setLoading(true);
    const result = await setPassword(pw);
    setLoading(false);
    if (result.error) setError(result.error.message);
  }

  return (
    <Shell title="Choose a password" subtitle={user?.email ? `For ${user.email}` : 'For your PFM Trial Tracker account'}>
      <form onSubmit={submit} className="space-y-4">
        <label className="block">
          <span className="mb-1.5 block text-sm text-slate-700">New password</span>
          <input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} required className={input} />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm text-slate-700">Confirm password</span>
          <input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required className={input} />
        </label>
        {error && <p role="alert" className="rounded-lg border border-red-700/20 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
        <button type="submit" disabled={loading} className={primary}>
          {loading && <Loader2 className="h-4 w-4 animate-spin" />}
          Save password
        </button>
      </form>
    </Shell>
  );
}
