const dateFormatter = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium',
  timeStyle: 'medium',
});

export const formatDate = (iso: string | null): string =>
  iso ? dateFormatter.format(new Date(iso)) : '—';

export const shortAddress = (address: string): string =>
  `${address.slice(0, 6)}…${address.slice(-4)}`;

export function formatUptime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return h > 0 ? `${h} j ${m} m` : `${m} m ${seconds % 60} d`;
}

export const SERVICE_LABEL: Record<string, string> = {
  database: 'Database',
  redis: 'Redis',
  rpc: 'RPC',
};

export const STATE_LABEL: Record<string, string> = {
  up: 'Aktif',
  down: 'Mati',
  disabled: 'Nonaktif',
  running: 'Berjalan',
  // Worker alive but the (future) execution agent is switched off; the X scanner may still run.
  paused: 'Aktif, eksekusi nonaktif',
  offline: 'Offline',
  unknown: 'Tidak diketahui',
  scanning: 'Memindai',
  idle: 'Menunggu jadwal',
  no_provider: 'Tanpa provider',
  degraded: 'Terganggu',
  rate_limited: 'Kena rate limit',
  completed: 'Selesai',
  partial: 'Sebagian',
  failed: 'Gagal',
  skipped: 'Dilewati',
};

export const RISK_LABEL: Record<string, string> = {
  low: 'Rendah',
  medium: 'Sedang',
  high: 'Tinggi',
  critical: 'Kritis',
};

export const CANDIDATE_STATUS_LABEL: Record<string, string> = {
  new: 'Baru',
  reviewing: 'Ditinjau',
  accepted: 'Diterima',
  rejected: 'Ditolak',
  analyzing: 'Dianalisis AI',
  pending_review: 'Menunggu tinjauan',
  duplicate: 'Duplikat',
  unverified: 'Belum terverifikasi',
  archived: 'Diarsipkan',
};

export const RECOMMENDATION_LABEL: Record<string, string> = {
  review: 'Layak ditinjau',
  watch: 'Pantau',
  ignore: 'Abaikan',
};

export const DIMENSION_LABEL: Record<string, string> = {
  authenticity: 'Keaslian',
  accountHistory: 'Riwayat akun',
  postingConsistency: 'Konsistensi posting',
  projectMetadata: 'Metadata proyek',
  launchAnnouncement: 'Pengumuman peluncuran',
  scamRisk: 'Risiko penipuan',
  duplicateRisk: 'Risiko duplikat',
};

export const formatNumber = (n: number | null): string =>
  n === null ? '—' : n.toLocaleString('id-ID');

/** Integer micro-USD to a display string (display only; never used for arithmetic). */
export const formatUsdMicro = (micro: number): string =>
  `$${(micro / 1_000_000).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
