'use client';

import { type FormEvent, useState } from 'react';
import { Dialog } from '@/components/Dialog';
import { api, say } from '@/lib/api';

/** Changes the password of whoever is signed in. */
export function PasswordDialog({ email, onClose }: { email: string; onClose: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [shown, setShown] = useState(false);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const type = shown ? 'text' : 'password';

  const save = async (event: FormEvent, done: () => void) => {
    event.preventDefault();
    if (next !== again) {
      setProblem('The two new passwords are not the same.');
      return;
    }
    setBusy(true);
    setProblem('');
    try {
      await api('/auth/password', 'POST', { current, next });
      say('Password changed.');
      done();
    } catch (error) {
      setProblem((error as Error).message);
      setBusy(false);
    }
  };

  return (
    <Dialog small title="Change password" subtitle={email} onClose={onClose}>
      {(leave) => (
        <form onSubmit={(event) => save(event, () => leave())} noValidate>
          <input type="hidden" name="username" autoComplete="username" value={email} readOnly />
          <div className="passwords">
            <label>Current password
              <input type={type} name="current" autoComplete="current-password" maxLength={200} value={current} onChange={(e) => setCurrent(e.target.value)} />
            </label>
            <label>New password, at least 10 characters
              <input type={type} name="next" autoComplete="new-password" maxLength={200} value={next} onChange={(e) => setNext(e.target.value)} />
            </label>
            <label>New password again
              <input type={type} name="again" autoComplete="new-password" maxLength={200} value={again} onChange={(e) => setAgain(e.target.value)} />
            </label>
            <label className="check">
              <input type="checkbox" checked={shown} onChange={(e) => setShown(e.target.checked)} />Show passwords
            </label>
          </div>
          {problem && <p className="problem" role="alert">{problem}</p>}
          <div className="buttons">
            <button type="button" onClick={() => leave()}>Cancel</button>
            <button type="submit" className="primary" disabled={busy || !current || !next || !again}>Change password</button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
