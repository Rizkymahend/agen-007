import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  Check,
  Filter,
  Hourglass,
  Radar,
  RefreshCw,
  ScrollText,
  Search,
  Sparkles,
  UserCheck,
  X as Reject,
} from 'lucide-react';
import { send, type CandidateSummary, type LogEntry, type ScannerStatus } from '../lib/api';
import { useResource, useSocketEvent } from '../lib/hooks';
import { CANDIDATE_STATUS_LABEL, formatNumber } from '../lib/format';
import { ErrorNote, RiskBadge } from '../components/ui';
import '../monitor.css';

const DAY_MS = 86_400_000;
const NEW_ACCOUNT_DAYS = 30;
const MAX_LIVE_LOGS = 120;

const timeAgo = (iso: string, now: number) => {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 60) return `${s} dtk lalu`;
  if (s < 3600) return `${Math.floor(s / 60)} mnt lalu`;
  if (s < 86_400) return `${Math.floor(s / 3600)} jam lalu`;
  return `${Math.floor(s / 86_400)} hari lalu`;
};

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

const countdown = (ms: number) => {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

const ageDays = (iso: string | null, now: number) =>
  iso ? Math.floor((now - Date.parse(iso)) / DAY_MS) : null;

/** Ticks every second so countdowns and "x mnt lalu" stay live. */
function useNow(): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

const AGENT_STEPS = [
  { key: 'scan', label: 'Scan X', icon: Radar },
  { key: 'filter', label: 'Filter aturan', icon: Filter },
  { key: 'ai', label: 'Analisis AI', icon: Sparkles },
  { key: 'review', label: 'Tinjauan kamu', icon: UserCheck },
] as const;

function agentActivity(state: ScannerStatus['state'] | undefined) {
  switch (state) {
    case 'scanning':
      return { text: 'Memindai X dan menilai postingan…', step: 0 };
    case 'idle':
      return { text: 'Menunggu scan berikutnya', step: 3 };
    case 'no_provider':
      return { text: 'Menunggu key X di .env', step: -1 };
    case 'disabled':
      return { text: 'Pemindai nonaktif (aktifkan di Pemindai X)', step: -1 };
    default:
      return { text: 'Worker offline', step: -1 };
  }
}

export function Monitor() {
  const now = useNow();
  const status = useResource<ScannerStatus>('/scanner/status');
  const candidates = useResource<CandidateSummary[]>('/candidates?limit=100');
  const logs = useResource<LogEntry[]>('/logs?limit=60');
  const [query, setQuery] = useState('');
  const [onlyNew, setOnlyNew] = useState(false);
  const [liveLogs, setLiveLogs] = useState<LogEntry[]>([]);
  const [tab, setTab] = useState<'candidates' | 'logs'>('logs');
  const [error, setError] = useState<string | null>(null);

  const reloadAll = useCallback(() => {
    status.reload();
    candidates.reload();
  }, [status.reload, candidates.reload]); // eslint-disable-line react-hooks/exhaustive-deps
  const onLog = useCallback((entry: LogEntry) => {
    setLiveLogs((prev) => [entry, ...prev].slice(0, MAX_LIVE_LOGS));
  }, []);
  useSocketEvent('scanner:update', reloadAll);
  const live = useSocketEvent<LogEntry>('log:entry', onLog);

  const s = status.data;
  const nextMs = s?.nextScanAt ? Date.parse(s.nextScanAt) - now : null;
  const lastAt = s?.lastScan?.startedAt ?? null;
  const progress =
    lastAt && s?.nextScanAt
      ? Math.min(
          100,
          Math.max(
            0,
            ((now - Date.parse(lastAt)) / (Date.parse(s.nextScanAt) - Date.parse(lastAt))) * 100,
          ),
        )
      : 0;

  const all = useMemo(() => candidates.data ?? [], [candidates.data]);
  const today = all.filter((c) => now - Date.parse(c.createdAt) < DAY_MS).length;
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return all.filter((c) => {
      if (onlyNew && (ageDays(c.accountCreatedAt, now) ?? Infinity) > NEW_ACCOUNT_DAYS)
        return false;
      if (!q) return true;
      return [c.accountUsername, c.projectName ?? '', c.postExcerpt].some((v) =>
        v.toLowerCase().includes(q),
      );
    });
  }, [all, query, onlyNew, now]);

  const allLogs = [...liveLogs, ...(logs.data ?? [])].filter(
    (entry, index, list) => list.findIndex((e) => e.id === entry.id) === index,
  );
  const activity = agentActivity(s?.state);

  const reject = async (id: string) => {
    setError(null);
    try {
      await send(`/candidates/${id}/reviews`, 'POST', { decision: 'rejected', note: '' });
      candidates.reload();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const scanNow = async () => {
    setError(null);
    try {
      await send('/scanner/run', 'POST');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="mon">
      <div className="bubbles" aria-hidden>
        <span className="b1" />
        <span className="b2" />
        <span className="b3" />
        <span className="b4" />
      </div>

      <div className="mon-bar">
        <div className="pill pill-timer">
          <span className="pill-label">SCAN BERIKUTNYA</span>
          <span className="mono">{nextMs !== null ? countdown(nextMs) : '--:--'}</span>
        </div>
        <div
          className={`pill ${s?.state === 'scanning' || s?.state === 'idle' ? 'pill-on' : 'pill-off'}`}
        >
          <Radar size={14} aria-hidden /> Pemindai: {s ? stateText(s.state) : '…'}
        </div>
        <div className={`pill ${live ? 'pill-on' : 'pill-off'}`}>
          <span className="dot" /> Realtime: {live ? 'ON' : 'OFF'}
        </div>
        <div className="pill pill-off" title="Wallet treasury belum dibangun">
          Saldo: belum terhubung
        </div>
        <button className="pill pill-btn" onClick={scanNow}>
          <RefreshCw size={14} aria-hidden /> Cek sekarang
        </button>
      </div>

      <div className="mon-sub">
        <span className="pill pill-soft">
          Scan terakhir {lastAt ? clock(lastAt) : '—'} · berikutnya{' '}
          {s?.nextScanAt ? clock(s.nextScanAt) : '—'}
        </span>
        <label className="mon-search">
          <Search size={14} aria-hidden />
          <input
            placeholder="Cari nama / username…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <button
          className={`pill pill-btn ${onlyNew ? 'pill-on' : ''}`}
          onClick={() => setOnlyNew((v) => !v)}
        >
          <Sparkles size={14} aria-hidden /> Hanya akun baru
        </button>
        <Link to="/pemindai" className="pill pill-btn">
          <Bell size={14} aria-hidden /> Filter & notifikasi
        </Link>
      </div>
      <ErrorNote message={error ?? status.error ?? candidates.error} />

      <div className="mon-grid">
        <section className="glass mon-left">
          <header className="mon-head">
            <div>
              <h2>
                <Radar size={16} aria-hidden /> Kandidat agen
              </h2>
              <p className="muted small">Postingan X yang lolos filter, menunggu tinjauanmu</p>
            </div>
            <span className={`chip ${s?.state === 'scanning' ? 'chip-live' : ''}`}>
              {s?.state === 'scanning' ? 'SCAN' : 'SIAGA'}
            </span>
          </header>
          <div className="mon-stats">
            <div className="stat">
              <span>Ditemukan</span>
              <b>{formatNumber(s?.totalCandidates ?? null)}</b>
            </div>
            <div className="stat">
              <span>Hari ini</span>
              <b>{formatNumber(today)}</b>
            </div>
          </div>
          <div className="mon-progress" title="Waktu menuju scan berikutnya">
            <span style={{ width: `${progress}%` }} />
          </div>

          <ul className="cand-list">
            {shown.length === 0 && (
              <li className="cand-empty muted">
                {all.length === 0
                  ? s?.state === 'no_provider'
                    ? 'Belum ada kandidat — isi key X di .env agar pemindai bisa bekerja.'
                    : 'Belum ada kandidat.'
                  : 'Tidak ada yang cocok dengan pencarian.'}
              </li>
            )}
            {shown.map((c) => {
              const age = ageDays(c.accountCreatedAt, now);
              return (
                <li key={c.id} className="cand">
                  <div className="cand-avatar" aria-hidden>
                    {(c.projectName ?? c.accountUsername).slice(0, 1).toUpperCase()}
                  </div>
                  <div className="cand-body">
                    <div className="cand-top">
                      <b>{c.projectName ? `$${c.projectName}` : c.accountUsername}</b>
                      <span className="muted">@{c.accountUsername}</span>
                      {age !== null && age <= NEW_ACCOUNT_DAYS && (
                        <span className="badge badge-green">AKUN BARU</span>
                      )}
                      {!c.accountHasLink && <span className="badge">TANPA WEBSITE</span>}
                      {c.tokenAddress && <span className="badge badge-red">ADA ALAMAT TOKEN</span>}
                      <RiskBadge level={c.riskLevel} />
                      <span className="cand-time muted small">{timeAgo(c.createdAt, now)}</span>
                    </div>
                    <p>{c.postExcerpt}</p>
                    <p className="muted small">
                      {age === null
                        ? 'umur akun ?'
                        : age === 0
                          ? 'akun dibuat hari ini'
                          : `akun umur ${age} hari`}{' '}
                      · {formatNumber(c.accountFollowers)} follower ·{' '}
                      {formatNumber(c.accountFollowing)} following ·{' '}
                      {formatNumber(c.accountPostCount)} post · skor {c.score}
                      {c.aiScore !== null
                        ? ` · AI ${c.aiScore}/risiko ${c.aiRiskScore}`
                        : ''} · {CANDIDATE_STATUS_LABEL[c.status]}
                    </p>
                    <div className="cand-actions">
                      <Link to={`/kandidat/${c.id}`} className="btn btn-glow">
                        <Check size={14} aria-hidden /> Tinjau
                      </Link>
                      <button className="btn danger" onClick={() => reject(c.id)}>
                        <Reject size={14} aria-hidden /> Tolak
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        <aside className="mon-right">
          <section className="glass agent">
            <header className="agent-head">
              <div className="agent-icon" aria-hidden>
                <Radar size={22} />
              </div>
              <div>
                <h2>Agen pemindai</h2>
                <p className="muted small">Scan X → filter → analisis AI → tinjauanmu</p>
              </div>
            </header>
            <div className="agent-now">
              <div className={`hourglass ${s?.state === 'scanning' ? 'spin' : ''}`} aria-hidden>
                <Hourglass size={22} />
              </div>
              <div>
                <span className="eyebrow">
                  {activity.step >= 0 ? 'SEDANG BEKERJA' : 'BERHENTI'}
                </span>
                <b>{activity.text}</b>
              </div>
            </div>
            <ol className="steps">
              {AGENT_STEPS.map((step, i) => (
                <li
                  key={step.key}
                  className={i === activity.step ? 'active' : i < activity.step ? 'done' : ''}
                >
                  <span className="step-dot">
                    <step.icon size={14} aria-hidden />
                  </span>
                  <span className="small">{step.label}</span>
                </li>
              ))}
            </ol>
          </section>

          <section className="glass pnl">
            <div className="pnl-head">
              <span className="eyebrow">PNL SEMUA TOKEN</span>
              <span className="muted small">0 token</span>
            </div>
            <b className="pnl-value muted">—</b>
            <p className="muted small">
              Terisi otomatis dari mesin akuntansi setelah wallet terhubung. Tidak ada angka contoh.
            </p>
            <div className="pnl-stats">
              {['Modal beli', 'Hasil jual', 'Fee creator', 'Win rate'].map((label) => (
                <div key={label} className="stat">
                  <span>{label}</span>
                  <b className="muted">—</b>
                </div>
              ))}
            </div>
          </section>

          <section className="glass mon-tabs">
            <div className="tabs">
              <button
                className={tab === 'candidates' ? 'on' : ''}
                onClick={() => setTab('candidates')}
              >
                <Sparkles size={14} aria-hidden /> Hasil AI
              </button>
              <button className={tab === 'logs' ? 'on' : ''} onClick={() => setTab('logs')}>
                <ScrollText size={14} aria-hidden /> Log agen ({allLogs.length})
              </button>
            </div>
            {tab === 'logs' ? (
              <ul className="logline-list">
                {allLogs.length === 0 && <li className="muted small">Belum ada log.</li>}
                {allLogs.map((l) => (
                  <li key={l.id} className={`logline logline-${l.level}`}>
                    <span className="mono small">{clock(l.createdAt)}</span>
                    <span>{l.message}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <ul className="logline-list">
                {all.filter((c) => c.aiStatus).length === 0 && (
                  <li className="muted small">
                    Belum ada analisis AI (isi anggaran harian Claude di .env).
                  </li>
                )}
                {all
                  .filter((c) => c.aiStatus)
                  .slice(0, 30)
                  .map((c) => (
                    <li key={c.id} className="logline">
                      <span className="mono small">@{c.accountUsername}</span>
                      <span>
                        {c.aiScore !== null
                          ? `keyakinan ${c.aiScore} · risiko ${c.aiRiskScore}`
                          : c.aiStatus}
                      </span>
                    </li>
                  ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}

function stateText(state: ScannerStatus['state']): string {
  return (
    {
      scanning: 'MEMINDAI',
      idle: 'ON',
      disabled: 'OFF',
      no_provider: 'BUTUH KEY X',
      offline: 'OFFLINE',
    } as const
  )[state];
}
