import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Filter, History, Play, PlugZap, Radar, Save } from 'lucide-react';
import { send, type ScanSession, type ScannerFilters, type ScannerStatus } from '../lib/api';
import { useResource, useSocketEvent } from '../lib/hooks';
import { formatDate, formatNumber } from '../lib/format';
import { AiStatusPanel } from '../components/AiStatusPanel';
import { Empty, ErrorNote, PageHeader, Panel, StatusDot } from '../components/ui';

const toList = (value: string) =>
  value
    .split(/[,\n]/)
    .map((v) => v.trim())
    .filter(Boolean);
const toCount = (value: string) => (value.trim() === '' ? null : Math.max(0, Number(value)));

export function Scanner() {
  const status = useResource<ScannerStatus>('/scanner/status');
  const sessions = useResource<ScanSession[]>('/scanner/sessions');
  const [runNote, setRunNote] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);

  const reloadStatus = status.reload;
  const reloadSessions = sessions.reload;
  const onScan = useCallback(() => {
    reloadStatus();
    reloadSessions();
  }, [reloadStatus, reloadSessions]);
  useSocketEvent('scanner:update', onScan);

  const runNow = async () => {
    setRunError(null);
    try {
      const { queued } = await send<{ queued: boolean }>('/scanner/run', 'POST');
      setRunNote(queued ? 'Scan manual masuk antrean.' : 'Scan manual sudah ada di antrean.');
    } catch (err) {
      setRunError((err as Error).message);
    }
  };

  const s = status.data;
  return (
    <>
      <PageHeader
        title="Pemindai X"
        subtitle="Memantau postingan publik X sesuai filter. Tetap berjalan di worker walau browser ditutup."
      />
      <div className="grid cols-3">
        <Panel
          title="Status Pemindai"
          icon={Radar}
          action={
            <button className="btn" onClick={runNow} title="Jalankan scan sekarang">
              <Play size={14} aria-hidden /> Scan sekarang
            </button>
          }
        >
          <ErrorNote message={status.error ?? runError} />
          {runNote && <p className="saved">{runNote}</p>}
          {s && (
            <dl className="kv">
              <dt>Kondisi</dt>
              <dd>
                <StatusDot state={s.state} />
              </dd>
              <dt>Scan terakhir</dt>
              <dd>{formatDate(s.lastScan?.startedAt ?? null)}</dd>
              <dt>Scan berikutnya</dt>
              <dd>{formatDate(s.nextScanAt)}</dd>
              <dt>Total kandidat</dt>
              <dd>{formatNumber(s.totalCandidates)}</dd>
            </dl>
          )}
        </Panel>
        <Panel title="Hasil Scan Terakhir" icon={History}>
          {!s?.lastScan && <Empty icon={History} title="Belum pernah scan" />}
          {s?.lastScan && (
            <dl className="kv">
              <dt>Status</dt>
              <dd>
                <StatusDot state={s.lastScan.status} />
              </dd>
              <dt>Postingan diambil</dt>
              <dd>{s.lastScan.postsFetched}</dd>
              <dt>Baru / duplikat</dt>
              <dd>
                {s.lastScan.newPosts} / {s.lastScan.duplicatePosts}
              </dd>
              <dt>Kandidat baru</dt>
              <dd>{s.lastScan.candidatesCreated}</dd>
            </dl>
          )}
          {s?.lastScan?.error && <p className="error-note">{s.lastScan.error}</p>}
        </Panel>
        <Panel title="Provider Data" icon={PlugZap}>
          {s && s.providers.length === 0 && (
            <Empty
              icon={PlugZap}
              title="Belum ada provider"
              hint="Isi X_BEARER_TOKEN (X API resmi) atau provider pihak ketiga berlisensi di .env, lalu restart worker."
            />
          )}
          {s?.providers.map((p) => (
            <div key={p.id} className="provider">
              <div className="provider-head">
                <span className="mono">{p.name}</span>
                <StatusDot state={p.status} />
              </div>
              <p className="muted small">
                {p.kind === 'official' ? 'X API resmi' : 'Pihak ketiga'} · OK {p.requestsOk} · gagal{' '}
                {p.requestsFailed}
                {p.rateLimitResetAt && ` · reset ${formatDate(p.rateLimitResetAt)}`}
              </p>
              {p.lastError && <p className="muted small">{p.lastError}</p>}
            </div>
          ))}
        </Panel>
      </div>
      <AiStatusPanel />
      <FiltersPanel />
      <Panel title="Riwayat Scan" icon={History}>
        <ErrorNote message={sessions.error} />
        {sessions.data?.length === 0 && <Empty icon={History} title="Belum ada sesi scan" />}
        {sessions.data && sessions.data.length > 0 && (
          <table className="table">
            <thead>
              <tr>
                <th>Mulai</th>
                <th>Pemicu</th>
                <th>Status</th>
                <th>Diambil</th>
                <th>Baru</th>
                <th>Kandidat</th>
                <th>Catatan</th>
              </tr>
            </thead>
            <tbody>
              {sessions.data.map((x) => (
                <tr key={x.id}>
                  <td>{formatDate(x.startedAt)}</td>
                  <td>{x.trigger === 'manual' ? 'Manual' : 'Jadwal'}</td>
                  <td>
                    <StatusDot state={x.status} />
                  </td>
                  <td>{x.postsFetched}</td>
                  <td>{x.newPosts}</td>
                  <td>{x.candidatesCreated}</td>
                  <td className="muted small">{x.error ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}

interface FilterDraft {
  scannerEnabled: boolean;
  dedupeEnabled: boolean;
  keywords: string;
  excludedKeywords: string;
  monitoredAccounts: string;
  excludedAccounts: string;
  languages: string;
  minFollowers: string;
  maxFollowers: string;
  minAccountAgeDays: string;
  minPosts: string;
  scanIntervalMinutes: string;
}

const toDraft = (f: ScannerFilters): FilterDraft => ({
  scannerEnabled: f.scannerEnabled,
  dedupeEnabled: f.dedupeEnabled,
  keywords: f.keywords.join(', '),
  excludedKeywords: f.excludedKeywords.join(', '),
  monitoredAccounts: f.monitoredAccounts.join(', '),
  excludedAccounts: f.excludedAccounts.join(', '),
  languages: f.languages.join(', '),
  minFollowers: f.minFollowers?.toString() ?? '',
  maxFollowers: f.maxFollowers?.toString() ?? '',
  minAccountAgeDays: f.minAccountAgeDays?.toString() ?? '',
  minPosts: f.minPosts?.toString() ?? '',
  scanIntervalMinutes: String(Math.round(f.scanIntervalSeconds / 60)),
});

const fromDraft = (d: FilterDraft): ScannerFilters => ({
  scannerEnabled: d.scannerEnabled,
  dedupeEnabled: d.dedupeEnabled,
  keywords: toList(d.keywords),
  excludedKeywords: toList(d.excludedKeywords),
  monitoredAccounts: toList(d.monitoredAccounts),
  excludedAccounts: toList(d.excludedAccounts),
  languages: toList(d.languages).map((l) => l.toLowerCase()),
  minFollowers: toCount(d.minFollowers),
  maxFollowers: toCount(d.maxFollowers),
  minAccountAgeDays: toCount(d.minAccountAgeDays),
  minPosts: toCount(d.minPosts),
  scanIntervalSeconds: Math.round(Number(d.scanIntervalMinutes) * 60),
});

const TEXT_FIELDS: Array<[keyof FilterDraft, string, string]> = [
  ['keywords', 'Kata kunci', 'launch, presale, $TOKEN'],
  ['excludedKeywords', 'Kata kunci dikecualikan', 'giveaway, airdrop'],
  ['monitoredAccounts', 'Akun dipantau', 'username1, username2'],
  ['excludedAccounts', 'Akun dikecualikan', 'spambot1'],
  ['languages', 'Bahasa (kode 2 huruf)', 'en, id'],
];

const NUMBER_FIELDS: Array<[keyof FilterDraft, string]> = [
  ['minFollowers', 'Pengikut minimum'],
  ['maxFollowers', 'Pengikut maksimum'],
  ['minAccountAgeDays', 'Umur akun minimum (hari)'],
  ['minPosts', 'Jumlah postingan minimum'],
  ['scanIntervalMinutes', 'Interval scan (menit, min. 1)'],
];

function FiltersPanel() {
  const remote = useResource<ScannerFilters>('/scanner/filters');
  const [draft, setDraft] = useState<FilterDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (remote.data) setDraft(toDraft(remote.data));
  }, [remote.data]);

  const update = (patch: Partial<FilterDraft>) => {
    setSaved(false);
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    setError(null);
    try {
      setDraft(toDraft(await send<ScannerFilters>('/scanner/filters', 'PUT', fromDraft(draft))));
      setSaved(true);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <Panel title="Filter Pemindai" icon={Filter}>
      <ErrorNote message={remote.error} />
      {draft && (
        <form className="filters" onSubmit={submit}>
          <div className="filters-toggles">
            <label className="toggle">
              <input
                type="checkbox"
                checked={draft.scannerEnabled}
                onChange={(e) => update({ scannerEnabled: e.target.checked })}
              />
              <span>Aktifkan pemindai terjadwal</span>
            </label>
            <label className="toggle">
              <input
                type="checkbox"
                checked={draft.dedupeEnabled}
                onChange={(e) => update({ dedupeEnabled: e.target.checked })}
              />
              <span>Saring duplikat</span>
            </label>
          </div>
          <div className="filters-grid">
            {TEXT_FIELDS.map(([key, label, placeholder]) => (
              <label key={key} className="field">
                <span>{label}</span>
                <input
                  value={draft[key] as string}
                  placeholder={placeholder}
                  onChange={(e) => update({ [key]: e.target.value })}
                />
              </label>
            ))}
            {NUMBER_FIELDS.map(([key, label]) => (
              <label key={key} className="field">
                <span>{label}</span>
                <input
                  type="number"
                  min={key === 'scanIntervalMinutes' ? 1 : 0}
                  value={draft[key] as string}
                  onChange={(e) => update({ [key]: e.target.value })}
                />
              </label>
            ))}
          </div>
          <ErrorNote message={error} />
          <div className="actions">
            <button className="btn primary">
              <Save size={16} aria-hidden /> Simpan filter
            </button>
            {saved && <span className="saved">Tersimpan — worker menerapkan dalam ±30 detik</span>}
          </div>
        </form>
      )}
    </Panel>
  );
}
