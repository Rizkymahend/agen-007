import { useState, type FormEvent } from 'react';
import { Lock } from 'lucide-react';
import { send } from '../lib/api';
import { ErrorNote } from '../components/ui';

export function Login({ onSuccess }: { onSuccess: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await send('/auth/login', 'POST', { password });
      onSuccess();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-wrap">
      <form className="panel login" onSubmit={submit}>
        <span className="brand-mark big">007</span>
        <h1>Agen 007</h1>
        <p className="muted">Dashboard lokal. Masukkan password untuk melanjutkan.</p>
        <label className="field">
          <span>Password</span>
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoFocus
            required
          />
        </label>
        <ErrorNote message={error} />
        <button className="btn primary" disabled={busy || !password}>
          <Lock size={16} aria-hidden />
          {busy ? 'Memeriksa…' : 'Masuk'}
        </button>
      </form>
    </div>
  );
}
