import { useEffect, useState, type FormEvent } from 'react';
import { Save, Settings as SettingsIcon } from 'lucide-react';
import { send, type AgentSettings } from '../lib/api';
import { useResource } from '../lib/hooks';
import { ErrorNote, PageHeader, Panel } from '../components/ui';

export function Settings() {
  const remote = useResource<AgentSettings>('/settings');
  const [form, setForm] = useState<AgentSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (remote.data) setForm(remote.data);
  }, [remote.data]);

  const update = (patch: Partial<AgentSettings>) => {
    setSaved(false);
    setForm((prev) => (prev ? { ...prev, ...patch } : prev));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!form) return;
    setError(null);
    try {
      setForm(await send<AgentSettings>('/settings', 'PUT', form));
      setSaved(true);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <>
      <PageHeader
        title="Pengaturan Agen"
        subtitle="Atur perilaku agen. Disimpan di database lokal."
      />
      <Panel title="Konfigurasi" icon={SettingsIcon}>
        <ErrorNote message={remote.error} />
        {form && (
          <form className="stack" onSubmit={submit}>
            <label className="toggle">
              <input
                type="checkbox"
                checked={form.agentEnabled}
                onChange={(e) => update({ agentEnabled: e.target.checked })}
              />
              <span>Aktifkan agen eksekusi</span>
            </label>
            <p className="muted small">
              Untuk modul eksekusi di fase berikutnya (belum ada transaksi apa pun). Tidak
              memengaruhi Pemindai X — pemindai diatur sendiri di halaman Pemindai X.
            </p>
            <label className="field">
              <span>Interval polling (detik, 5–3600)</span>
              <input
                type="number"
                min={5}
                max={3600}
                value={form.pollIntervalSeconds}
                onChange={(e) => update({ pollIntervalSeconds: Number(e.target.value) })}
              />
            </label>
            <label className="field">
              <span>Batas gas maksimum (gwei, kosongkan = tanpa batas)</span>
              <input
                type="number"
                min={0}
                step="any"
                value={form.maxGasGwei ?? ''}
                onChange={(e) =>
                  update({ maxGasGwei: e.target.value === '' ? null : Number(e.target.value) })
                }
              />
            </label>
            <label className="field">
              <span>Catatan</span>
              <textarea
                rows={3}
                maxLength={2000}
                value={form.notes}
                onChange={(e) => update({ notes: e.target.value })}
              />
            </label>
            <ErrorNote message={error} />
            <div className="actions">
              <button className="btn primary">
                <Save size={16} aria-hidden />
                Simpan
              </button>
              {saved && <span className="saved">Tersimpan</span>}
            </div>
          </form>
        )}
      </Panel>
    </>
  );
}
