import { Router } from 'express';
import { AppError, ok } from '@agen-007/shared';
import type { AppDeps } from '../deps.js';
import { ScannerUnavailableError } from '../services/scanner.js';

const DAY_MS = 86_400_000;

const startOfUtcDay = () => {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d;
};

/** AI status and manual re-analysis. Exposes configuration flags and spend, never the API key. */
export function aiRouter(deps: AppDeps): Router {
  const router = Router();

  router.get('/ai/status', async (_req, res) => {
    const { ai } = deps.config;
    const [today, week] = await Promise.all([
      deps.repos.ai.usageSince(startOfUtcDay()),
      deps.repos.ai.usageSince(new Date(Date.now() - 7 * DAY_MS)),
    ]);
    res.json(
      ok({
        enabled: ai.enabled,
        state: ai.enabled
          ? 'enabled'
          : ai.apiKeyPresent
            ? 'budget_not_set'
            : 'waiting_for_credentials',
        model: ai.model,
        effort: ai.effort,
        dailyBudgetMicroUsd: ai.dailyBudgetMicroUsd,
        minRuleScore: ai.minRuleScore,
        today,
        last7Days: week,
      }),
    );
  });

  router.post('/candidates/:id/analyze', async (req, res) => {
    if (!deps.config.ai.enabled) {
      throw new AppError(
        409,
        'AI_DISABLED',
        'Analisis AI belum aktif: isi ANTHROPIC_API_KEY dan anggaran harian',
      );
    }
    if (!(await deps.repos.candidates.get(req.params.id))) {
      throw new AppError(404, 'CANDIDATE_NOT_FOUND', 'Kandidat tidak ditemukan');
    }
    try {
      const { queued } = await deps.scanner.analyzeCandidate(req.params.id);
      res.status(queued ? 202 : 200).json(ok({ queued }));
    } catch (error) {
      if (error instanceof ScannerUnavailableError) {
        throw new AppError(503, 'QUEUE_UNAVAILABLE', 'Antrean tidak tersedia (Redis mati)');
      }
      throw error;
    }
  });

  return router;
}
