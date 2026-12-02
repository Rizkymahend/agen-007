import { TelegramNotifier } from '@agen-007/notify';
import type { AppConfig } from '@agen-007/config';
import type { Repositories } from '@agen-007/database';
import type { CandidateAnalysis, Logger, ScanSessionRecord } from '@agen-007/shared';

const RISK_TEXT: Record<string, string> = {
  low: 'Rendah',
  medium: 'Sedang',
  high: 'Tinggi',
  critical: 'Kritis',
};

/**
 * Telegram hooks for the worker. Returns no-op hooks when Telegram is not configured.
 * Messages never contain credentials (and are scrubbed again by the notifier).
 */
export function setupNotifications(
  config: Readonly<AppConfig>,
  repos: Repositories,
  logger: Logger,
) {
  const { botToken, chatId } = config.telegram;
  if (!botToken || !chatId) {
    logger.info('telegram notifications disabled (WAITING_FOR_CREDENTIALS)');
    return { onCandidateCreated: async () => undefined, onScanFinished: async () => undefined };
  }
  const notifier = new TelegramNotifier({ botToken, chatId });
  const sent = (ok: boolean, kind: string) => {
    if (!ok) logger.warn({ kind }, 'telegram notification failed');
  };

  return {
    async onCandidateCreated(candidateId: string, analysis: CandidateAnalysis) {
      if (analysis.recommendation === 'ignore') return;
      const detail = await repos.candidates.get(candidateId);
      if (!detail) return;
      const name = analysis.projectName ? `$${analysis.projectName}` : 'Tanpa nama';
      sent(
        await notifier.send({
          kind: 'candidate_new',
          title: `${name} dari @${detail.account.username}`,
          lines: [
            `Skor aturan: ${analysis.score} | Risiko: ${RISK_TEXT[analysis.riskLevel] ?? analysis.riskLevel}`,
            detail.post.text.slice(0, 200),
            detail.source.url,
          ],
        }),
        'candidate_new',
      );
    },
    async onScanFinished(session: ScanSessionRecord) {
      if (session.status !== 'failed') return;
      sent(
        await notifier.send({
          kind: 'scan_failed',
          title: `sesi ${session.id.slice(0, 8)}`,
          lines: [session.error ?? 'tanpa keterangan'],
        }),
        'scan_failed',
      );
    },
  };
}
