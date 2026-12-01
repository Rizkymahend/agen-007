import { HandCoins, PlugZap } from 'lucide-react';
import type { Integrations } from '../lib/api';
import { useResource } from '../lib/hooks';
import { Empty, ErrorNote, PageHeader, Panel, StatusDot } from '../components/ui';

export function ClaimFee() {
  const integrations = useResource<Integrations>('/integrations');
  const montra = integrations.data?.montra;

  return (
    <>
      <PageHeader title="Klaim Fee" subtitle="Klaim fee kreator dari token Montra milikmu." />
      <Panel title="Koneksi Montra" icon={PlugZap}>
        <ErrorNote message={integrations.error} />
        {montra && (
          <dl className="kv">
            <dt>Status</dt>
            <dd>
              <StatusDot state={montra.configured ? 'up' : 'disabled'} />
            </dd>
            <dt>Factory</dt>
            <dd className="mono">
              {montra.factoryAddress ?? 'Belum diatur (MONTRA_FACTORY_ADDRESS)'}
            </dd>
          </dl>
        )}
      </Panel>
      <Panel title="Fee yang Bisa Diklaim" icon={HandCoins}>
        <Empty
          icon={HandCoins}
          title="Fitur klaim belum tersedia"
          hint="Pembacaan fee dan transaksi klaim dibangun di fase berikutnya. Tidak ada data yang ditampilkan sampai terhubung ke kontrak asli."
        />
      </Panel>
    </>
  );
}
