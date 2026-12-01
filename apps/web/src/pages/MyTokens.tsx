import { Coins, History } from 'lucide-react';
import type { TransactionRecord } from '../lib/api';
import { useResource } from '../lib/hooks';
import { formatDate, shortAddress } from '../lib/format';
import { Empty, ErrorNote, PageHeader, Panel } from '../components/ui';

export function MyTokens() {
  const txs = useResource<TransactionRecord[]>('/transactions?limit=50');

  return (
    <>
      <PageHeader
        title="Token Saya"
        subtitle="Token yang kamu pegang dan riwayat transaksi agen."
      />
      <Panel title="Portofolio" icon={Coins}>
        <Empty
          icon={Coins}
          title="Belum ada token terlacak"
          hint="Saldo token dibaca dari chain setelah integrasi Montra aktif."
        />
      </Panel>
      <Panel title="Riwayat Transaksi" icon={History}>
        <ErrorNote message={txs.error} />
        {txs.data?.length === 0 && <Empty icon={History} title="Belum ada transaksi" />}
        {txs.data && txs.data.length > 0 && (
          <table className="table">
            <thead>
              <tr>
                <th>Hash</th>
                <th>Jenis</th>
                <th>Status</th>
                <th>Wallet</th>
                <th>Waktu</th>
              </tr>
            </thead>
            <tbody>
              {txs.data.map((tx) => (
                <tr key={tx.id}>
                  <td className="mono">{shortAddress(tx.hash)}</td>
                  <td>{tx.kind}</td>
                  <td>{tx.status}</td>
                  <td className="mono">{shortAddress(tx.walletAddress)}</td>
                  <td>{formatDate(tx.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}
