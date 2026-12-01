import { useState, type FormEvent } from 'react';
import { Search } from 'lucide-react';
import { api, type NativeBalance } from '../lib/api';
import { ErrorNote, PageHeader, Panel } from '../components/ui';

const ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/;

export function CheckWallet() {
  const [address, setAddress] = useState('');
  const [result, setResult] = useState<NativeBalance | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = address.trim();
    if (!ADDRESS_PATTERN.test(trimmed)) {
      setError('Alamat harus 0x diikuti 40 karakter hex.');
      return;
    }
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      setResult(await api<NativeBalance>(`/wallets/balance/${trimmed}`));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Cek Wallet"
        subtitle="Baca saldo native langsung dari RPC (data on-chain asli)."
      />
      <Panel title="Alamat" icon={Search}>
        <form className="row-form" onSubmit={submit}>
          <input
            className="mono"
            placeholder="0x…"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            spellCheck={false}
          />
          <button className="btn primary" disabled={busy}>
            {busy ? 'Membaca…' : 'Cek'}
          </button>
        </form>
        <ErrorNote message={error} />
        {result && (
          <dl className="kv">
            <dt>Alamat</dt>
            <dd className="mono">{result.address}</dd>
            <dt>Saldo</dt>
            <dd className="big-number">{result.formatted}</dd>
            <dt>Chain ID</dt>
            <dd>{result.chainId}</dd>
            <dt>Blok</dt>
            <dd>{result.blockNumber.toLocaleString('id-ID')}</dd>
          </dl>
        )}
      </Panel>
    </>
  );
}
