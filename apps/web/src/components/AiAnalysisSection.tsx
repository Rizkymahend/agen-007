import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { send, type CandidateDetail } from '../lib/api';
import { formatDate, formatUsdMicro } from '../lib/format';
import { ErrorNote } from './ui';

const AI_STATUS_LABEL: Record<string, string> = {
  completed: 'Selesai',
  analyzing: 'Sedang dianalisis',
  retrying: 'Akan dicoba ulang',
  invalid: 'Respons tidak valid (diabaikan)',
  refused: 'Ditolak model',
  truncated: 'Terpotong',
  unparsed: 'Tidak dapat dibaca',
  failed: 'Gagal',
  budget_exceeded: 'Dilewati: anggaran harian habis',
  budget_unconfigured: 'Dilewati: AI belum dikonfigurasi',
  input_too_large: 'Dilewati: input terlalu besar',
};

interface AiOutput {
  project_name: string | null;
  symbol: string | null;
  description: string;
  launch_intent: boolean;
  confidence_score: number;
  risk_score: number;
  risk_factors: Array<{ code: string; severity: string; detail: string }>;
  duplicate_project_suspected: boolean;
  decision: string;
  reasoning: string;
}

/** Shows the latest Claude analysis. Purely informational: it cannot approve anything. */
export function AiAnalysisSection({
  detail,
  onQueued,
}: {
  detail: CandidateDetail;
  onQueued: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const ai = detail.aiAnalysis;
  const out = ai?.output as AiOutput | null | undefined;

  const reanalyze = async () => {
    setError(null);
    try {
      const { queued } = await send<{ queued: boolean }>(
        `/candidates/${detail.id}/analyze`,
        'POST',
      );
      setNote(queued ? 'Analisis AI masuk antrean.' : 'Analisis AI sudah ada di antrean.');
      onQueued();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <>
      <h3>
        <Sparkles size={14} aria-hidden /> Analisis AI (Claude)
      </h3>
      {!ai && (
        <p className="muted">
          {detail.aiStatus
            ? (AI_STATUS_LABEL[detail.aiStatus] ?? detail.aiStatus)
            : 'Belum dianalisis.'}
        </p>
      )}
      {ai && (
        <dl className="kv">
          <dt>Status</dt>
          <dd>{AI_STATUS_LABEL[ai.status] ?? ai.status}</dd>
          <dt>Model</dt>
          <dd className="mono small">{ai.model}</dd>
          <dt>Biaya</dt>
          <dd>{formatUsdMicro(ai.costMicroUsd)}</dd>
          <dt>Waktu</dt>
          <dd>{formatDate(ai.createdAt)}</dd>
        </dl>
      )}
      {out && (
        <>
          <dl className="kv">
            <dt>Proyek / simbol</dt>
            <dd>
              {out.project_name ?? '—'} {out.symbol ? `($${out.symbol})` : ''}
            </dd>
            <dt>Niat peluncuran</dt>
            <dd>{out.launch_intent ? 'Ya' : 'Tidak'}</dd>
            <dt>Keyakinan / risiko</dt>
            <dd>
              {out.confidence_score} /{' '}
              <span className={out.risk_score >= 50 ? 'neg' : ''}>{out.risk_score}</span>
            </dd>
            <dt>Dugaan duplikat</dt>
            <dd>{out.duplicate_project_suspected ? 'Ya' : 'Tidak'}</dd>
            <dt>Saran</dt>
            <dd>
              {out.decision === 'reject_suggested'
                ? 'Disarankan ditolak'
                : 'Perlu tinjauan manusia'}
            </dd>
            <dt>Otorisasi</dt>
            <dd>Belum terverifikasi (hanya bisa diverifikasi manusia)</dd>
          </dl>
          <p className="small">{out.reasoning}</p>
          {out.risk_factors.length > 0 && (
            <ul className="indicators">
              {out.risk_factors.map((f, i) => (
                <li key={i} className={`indicator indicator-${f.severity}`}>
                  <span className="indicator-sev">{f.code}</span>
                  {f.detail}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {ai && ai.errors.length > 0 && <p className="muted small">{ai.errors.join('; ')}</p>}
      <ErrorNote message={error} />
      {note && <p className="saved">{note}</p>}
      <div className="actions">
        <button type="button" className="btn" onClick={reanalyze}>
          <Sparkles size={14} aria-hidden /> Analisis ulang dengan AI
        </button>
      </div>
    </>
  );
}
