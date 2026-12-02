import { Sparkles } from 'lucide-react';
import { useResource } from '../lib/hooks';
import { formatNumber, formatUsdMicro } from '../lib/format';
import { ErrorNote, Panel, StatusDot } from './ui';

interface AiUsage {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  costMicroUsd: number;
}

interface AiStatus {
  enabled: boolean;
  state: 'enabled' | 'budget_not_set' | 'waiting_for_credentials';
  model: string;
  effort: string;
  dailyBudgetMicroUsd: number;
  minRuleScore: number;
  today: AiUsage;
  last7Days: AiUsage;
}

const STATE_TEXT: Record<AiStatus['state'], string> = {
  enabled: 'Aktif',
  budget_not_set: 'Anggaran harian belum diisi',
  waiting_for_credentials: 'Menunggu ANTHROPIC_API_KEY',
};

export function AiStatusPanel() {
  const status = useResource<AiStatus>('/ai/status');
  const s = status.data;
  return (
    <Panel title="Analisis AI (Claude)" icon={Sparkles}>
      <ErrorNote message={status.error} />
      {s && (
        <dl className="kv">
          <dt>Kondisi</dt>
          <dd>
            <StatusDot state={s.enabled ? 'up' : 'disabled'} /> {STATE_TEXT[s.state]}
          </dd>
          <dt>Model</dt>
          <dd className="mono small">
            {s.model} · effort {s.effort}
          </dd>
          <dt>Hari ini</dt>
          <dd>
            {formatUsdMicro(s.today.costMicroUsd)} / {formatUsdMicro(s.dailyBudgetMicroUsd)} ·{' '}
            {formatNumber(s.today.calls)} panggilan
          </dd>
          <dt>7 hari</dt>
          <dd>
            {formatUsdMicro(s.last7Days.costMicroUsd)} · {formatNumber(s.last7Days.calls)} panggilan
          </dd>
          <dt>Ambang skor aturan</dt>
          <dd>≥ {s.minRuleScore}</dd>
        </dl>
      )}
    </Panel>
  );
}
