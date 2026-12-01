import { useState, type FormEvent } from 'react';
import { Plus, Trash2, Wallet } from 'lucide-react';
import { send, type WalletEntry } from '../lib/api';
import { useResource } from '../lib/hooks';
import { formatDate } from '../lib/format';
import { Empty, ErrorNote, PageHeader, Panel } from '../components/ui';

export function Wallets() {
  const wallets = useResource<WalletEntry[]>('/wallets');
  const [label, setLabel] = useState('');
  const [address, setAddress] = useState('');
  const [error, setError] = useState<string | null>(null);

  const add = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      await send('/wallets', 'POST', { label, address: address.trim() });
      setLabel('');
      setAddress('');
      wallets.reload();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const remove = async (wallet: WalletEntry) => {
    setError(null);
    try {
      await send(`/wallets/${wallet.id}`, 'DELETE');
      wallets.reload();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <>
      <PageHeader
        title="Kelola Wallet"
        subtitle="Daftar wallet yang dipantau (watch-only). Private key tidak pernah disimpan."
      />
      <Panel title="Tambah Wallet" icon={Plus}>
        <form className="row-form" onSubmit={add}>
          <input
            placeholder="Label"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            maxLength={64}
            required
          />
          <input
            className="mono"
            placeholder="0x…"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            spellCheck={false}
            required
          />
          <button className="btn primary">Tambah</button>
        </form>
        <ErrorNote message={error} />
      </Panel>
      <Panel title="Wallet Terdaftar" icon={Wallet}>
        <ErrorNote message={wallets.error} />
        {wallets.data?.length === 0 && <Empty icon={Wallet} title="Belum ada wallet" />}
        {wallets.data && wallets.data.length > 0 && (
          <table className="table">
            <thead>
              <tr>
                <th>Label</th>
                <th>Alamat</th>
                <th>Ditambahkan</th>
                <th aria-label="Aksi" />
              </tr>
            </thead>
            <tbody>
              {wallets.data.map((w) => (
                <tr key={w.id}>
                  <td>{w.label}</td>
                  <td className="mono">{w.address}</td>
                  <td>{formatDate(w.createdAt)}</td>
                  <td>
                    <button
                      className="btn icon danger"
                      aria-label={`Hapus ${w.label}`}
                      onClick={() => remove(w)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}
