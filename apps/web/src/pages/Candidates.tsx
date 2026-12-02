import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ExternalLink, ScanSearch, ShieldAlert, X as Close } from 'lucide-react';
import { send, type CandidateDetail, type CandidateSummary } from '../lib/api';
import { useResource } from '../lib/hooks';
import {
  CANDIDATE_STATUS_LABEL,
  DIMENSION_LABEL,
  RECOMMENDATION_LABEL,
  RISK_LABEL,
  formatDate,
  formatNumber,
  shortAddress,
} from '../lib/format';
import { AiAnalysisSection } from '../components/AiAnalysisSection';
import { Empty, ErrorNote, PageHeader, Panel, RiskBadge } from '../components/ui';

const PAGE_SIZE = 25;

export function Candidates() {
  const { id } = useParams();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [risk, setRisk] = useState('');
  const [sort, setSort] = useState('newest');
  const [offset, setOffset] = useState(0);

  const path = useMemo(() => {
    const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset), sort });
    if (q.trim()) params.set('q', q.trim());
    if (status) params.set('status', status);
    if (risk) params.set('risk', risk);
    return `/candidates?${params}`;
  }, [q, status, risk, sort, offset]);
  const list = useResource<CandidateSummary[]>(path);

  const resetPage =
    <T,>(setter: (v: T) => void) =>
    (value: T) => {
      setOffset(0);
      setter(value);
    };

  return (
    <>
      <PageHeader
        title="Kandidat"
        subtitle="Proyek yang ditemukan Pemindai X. Skor hanya informasi — tidak pernah memicu transaksi."
      />
      <Panel title="Cari & Saring" icon={ScanSearch}>
        <div className="row-form">
          <input
            placeholder="Cari nama proyek, alamat token, akun, atau isi postingan…"
            value={q}
            onChange={(e) => resetPage(setQ)(e.target.value)}
          />
          <select value={status} onChange={(e) => resetPage(setStatus)(e.target.value)}>
            <option value="">Semua status</option>
            {Object.entries(CANDIDATE_STATUS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <select value={risk} onChange={(e) => resetPage(setRisk)(e.target.value)}>
            <option value="">Semua risiko</option>
            {Object.entries(RISK_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="newest">Terbaru</option>
            <option value="score">Skor tertinggi</option>
          </select>
        </div>
      </Panel>
      <div className={`split ${id ? 'split-open' : ''}`}>
        <Panel title="Daftar Kandidat" icon={ScanSearch}>
          <ErrorNote message={list.error} />
          {list.data?.length === 0 && (
            <Empty
              icon={ScanSearch}
              title="Tidak ada kandidat"
              hint="Ubah filter pencarian, atau tunggu scan berikutnya."
            />
          )}
          {list.data && list.data.length > 0 && (
            <table className="table">
              <thead>
                <tr>
                  <th>Proyek</th>
                  <th>Akun</th>
                  <th>Skor</th>
                  <th>Risiko</th>
                  <th>AI</th>
                  <th>Status</th>
                  <th>Sumber</th>
                </tr>
              </thead>
              <tbody>
                {list.data.map((c) => (
                  <tr key={c.id} className={c.id === id ? 'row-active' : ''}>
                    <td>
                      <Link to={`/kandidat/${c.id}`} className="mono">
                        {c.projectName
                          ? `$${c.projectName}`
                          : c.tokenAddress
                            ? shortAddress(c.tokenAddress)
                            : 'Tanpa nama'}
                      </Link>
                    </td>
                    <td>@{c.accountUsername}</td>
                    <td>{c.score}</td>
                    <td>
                      <RiskBadge level={c.riskLevel} />
                    </td>
                    <td className="small">
                      {c.aiScore !== null
                        ? `${c.aiScore} / risiko ${c.aiRiskScore}`
                        : (c.aiStatus ?? '—')}
                    </td>
                    <td>{CANDIDATE_STATUS_LABEL[c.status]}</td>
                    <td className="mono small">{c.provider}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="pager">
            <button
              className="btn"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
            >
              Sebelumnya
            </button>
            <button
              className="btn"
              disabled={(list.data?.length ?? 0) < PAGE_SIZE}
              onClick={() => setOffset(offset + PAGE_SIZE)}
            >
              Berikutnya
            </button>
          </div>
        </Panel>
        {id && <CandidateDetailPanel id={id} onReviewed={list.reload} />}
      </div>
    </>
  );
}

const SEVERITY_LABEL: Record<string, string> = { info: 'Info', warn: 'Peringatan', high: 'Tinggi' };
const NEGATIVE_DIMENSIONS = new Set(['scamRisk', 'duplicateRisk']);

function CandidateDetailPanel({ id, onReviewed }: { id: string; onReviewed: () => void }) {
  const navigate = useNavigate();
  const detail = useResource<CandidateDetail>(`/candidates/${id}`);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const review = async (decision: string, event?: FormEvent) => {
    event?.preventDefault();
    setError(null);
    try {
      await send(`/candidates/${id}/reviews`, 'POST', { decision, note });
      setNote('');
      detail.reload();
      onReviewed();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const d = detail.data;
  return (
    <Panel
      title="Detail Kandidat"
      icon={ShieldAlert}
      action={
        <button
          className="btn icon"
          aria-label="Tutup detail"
          onClick={() => navigate('/kandidat')}
        >
          <Close size={16} />
        </button>
      }
    >
      <ErrorNote message={detail.error} />
      {d && (
        <div className="detail">
          <div className="detail-score">
            <span className="big-number">{d.score}</span>
            <RiskBadge level={d.riskLevel} />
            <span className="muted">{RECOMMENDATION_LABEL[d.recommendation]}</span>
          </div>
          <p className="notice">
            Penilaian otomatis ({d.analysis.analyzerVersion}) hanya informasi. Keputusan tetap di
            tanganmu dan tidak ada transaksi yang dijalankan dari sini.
          </p>

          <AiAnalysisSection detail={d} onQueued={detail.reload} />

          <h3>Indikator Risiko</h3>
          {d.analysis.indicators.length === 0 && <p className="muted">Tidak ada indikator.</p>}
          <ul className="indicators">
            {d.analysis.indicators.map((i, n) => (
              <li key={n} className={`indicator indicator-${i.severity}`}>
                <span className="indicator-sev">{SEVERITY_LABEL[i.severity]}</span>
                {i.detail}
              </li>
            ))}
          </ul>

          <h3>Skor per Dimensi</h3>
          <ul className="bars">
            {Object.entries(d.analysis.dimensions).map(([key, value]) => (
              <li key={key}>
                <span>{DIMENSION_LABEL[key] ?? key}</span>
                <span className="bar">
                  <span
                    className={NEGATIVE_DIMENSIONS.has(key) ? 'bar-fill bad' : 'bar-fill'}
                    style={{ width: `${value}%` }}
                  />
                </span>
                <span className="mono small">{value}</span>
              </li>
            ))}
          </ul>

          <h3>Postingan</h3>
          <blockquote className="post">{d.post.text}</blockquote>
          <dl className="kv">
            <dt>Diposting</dt>
            <dd>{formatDate(d.post.postedAt)}</dd>
            <dt>Bahasa</dt>
            <dd>{d.post.lang}</dd>
            <dt>Suka / repost / balasan</dt>
            <dd>
              {d.post.metrics
                ? `${formatNumber(d.post.metrics.likes ?? null)} / ${formatNumber(d.post.metrics.reposts ?? null)} / ${formatNumber(d.post.metrics.replies ?? null)}`
                : 'Tidak tersedia'}
            </dd>
            {d.tokenAddress && (
              <>
                <dt>Alamat token</dt>
                <dd className="mono">{d.tokenAddress}</dd>
              </>
            )}
          </dl>

          <h3>Akun</h3>
          <dl className="kv">
            <dt>Akun</dt>
            <dd>
              {d.account.displayName} (@{d.account.username}){d.account.verified ? ' ✓' : ''}
            </dd>
            <dt>Pengikut / mengikuti</dt>
            <dd>
              {formatNumber(d.account.followers)} / {formatNumber(d.account.following)}
            </dd>
            <dt>Jumlah postingan</dt>
            <dd>{formatNumber(d.account.postCount)}</dd>
            <dt>Dibuat</dt>
            <dd>{formatDate(d.account.accountCreatedAt)}</dd>
          </dl>

          <h3>Sumber Data</h3>
          <dl className="kv">
            <dt>Provider</dt>
            <dd className="mono">
              {d.source.provider} (
              {d.source.providerKind === 'official' ? 'X API resmi' : 'pihak ketiga'})
            </dd>
            <dt>Diambil</dt>
            <dd>{formatDate(d.source.fetchedAt)}</dd>
            <dt>Tautan asli</dt>
            <dd>
              <a href={d.source.url} target="_blank" rel="noreferrer noopener" className="link">
                Buka di X <ExternalLink size={12} aria-hidden />
              </a>
            </dd>
          </dl>

          <h3>Tinjauan</h3>
          <form className="stack" onSubmit={(e) => review('reviewing', e)}>
            <textarea
              rows={2}
              maxLength={1000}
              placeholder="Catatan (opsional)"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <ErrorNote message={error} />
            <div className="actions">
              <button type="button" className="btn primary" onClick={() => review('accepted')}>
                Terima
              </button>
              <button type="submit" className="btn">
                Tandai ditinjau
              </button>
              <button type="button" className="btn danger" onClick={() => review('rejected')}>
                Tolak
              </button>
              <button type="button" className="btn" onClick={() => review('archived')}>
                Arsipkan
              </button>
            </div>
          </form>
          <ul className="reviews">
            {d.reviews.map((r) => (
              <li key={r.id}>
                <strong>{CANDIDATE_STATUS_LABEL[r.decision]}</strong> · {formatDate(r.createdAt)}
                {r.note && <p className="muted">{r.note}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}
