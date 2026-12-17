'use client';

import { useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useState } from 'react';
import { Icon } from '@/components/Icon';
import { api } from '@/lib/api';

/** Only goes back to a page of this app, never to another website. */
const safe = (next: string | null) => (next && /^\/(?![/\\])/.test(next) && !next.startsWith('/login') ? next : '/');

function SignIn() {
  const next = safe(useSearchParams().get('next'));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [shown, setShown] = useState(false);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const signIn = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setProblem('');
    try {
      await api('/auth/login', 'POST', { email, password });
      window.location.assign(next); // a full load, so nothing from before the sign-in is left
    } catch (error) {
      setProblem((error as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <div className="login-logo"><b>TSM</b><span>Total Site Management LLC</span></div>
      <form onSubmit={signIn} noValidate>
        <p className="welcome">Welcome back</p>
        <h1>Sign in</h1>
        <p>Use your work email to open quotations and invoices.</p>
        <label>Email
          <input type="email" name="email" value={email} autoComplete="username" autoFocus placeholder="name@totalsitemanagement.com"
            onChange={(event) => setEmail(event.target.value)} />
        </label>
        <label>Password
          <span className="password">
            <input type={shown ? 'text' : 'password'} name="password" value={password} autoComplete="current-password" placeholder="********"
              onChange={(event) => setPassword(event.target.value)} />
            <button type="button" aria-label={shown ? 'Hide password' : 'Show password'} onClick={() => setShown(!shown)}>
              <Icon name={shown ? 'eyeOff' : 'eye'} />
            </button>
          </span>
        </label>
        {problem && <p className="problem" role="alert">{problem}</p>}
        <button type="submit" className="primary" disabled={busy || !email.trim() || !password}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <p className="help">Forgot password? Contact admin.</p>
      </form>
    </div>
  );
}

export default function LoginPage() {
  return <Suspense><SignIn /></Suspense>;
}
