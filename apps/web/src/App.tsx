import { useCallback, useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { api, send } from './lib/api';
import { Candidates } from './pages/Candidates';
import { CheckWallet } from './pages/CheckWallet';
import { ClaimFee } from './pages/ClaimFee';
import { Login } from './pages/Login';
import { Monitor } from './pages/Monitor';
import { MyTokens } from './pages/MyTokens';
import { Scanner } from './pages/Scanner';
import { Settings } from './pages/Settings';
import { Wallets } from './pages/Wallets';

type AuthState = 'checking' | 'in' | 'out';

export function App() {
  const [auth, setAuth] = useState<AuthState>('checking');

  useEffect(() => {
    api<{ authenticated: boolean }>('/auth/session')
      .then((s) => setAuth(s.authenticated ? 'in' : 'out'))
      .catch(() => setAuth('out'));
  }, []);

  const logout = useCallback(() => {
    send('/auth/logout', 'POST')
      .catch(() => undefined)
      .finally(() => setAuth('out'));
  }, []);

  if (auth === 'checking') return <div className="boot">Memuat…</div>;
  if (auth === 'out') return <Login onSuccess={() => setAuth('in')} />;

  return (
    <Routes>
      <Route element={<Layout onLogout={logout} />}>
        <Route index element={<Monitor />} />
        <Route path="pemindai" element={<Scanner />} />
        <Route path="kandidat" element={<Candidates />} />
        <Route path="kandidat/:id" element={<Candidates />} />
        <Route path="klaim-fee" element={<ClaimFee />} />
        <Route path="cek-wallet" element={<CheckWallet />} />
        <Route path="token-saya" element={<MyTokens />} />
        <Route path="pengaturan" element={<Settings />} />
        <Route path="wallet" element={<Wallets />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
