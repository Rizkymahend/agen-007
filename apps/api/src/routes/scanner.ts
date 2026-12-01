import { Router } from 'express';
import {
  AppError,
  candidateQuerySchema,
  candidateReviewSchema,
  ok,
  scannerFiltersSchema,
} from '@agen-007/shared';
import type { AppDeps } from '../deps.js';
import { ScannerUnavailableError } from '../services/scanner.js';

const SESSION_LIST_LIMIT = 20;

export function scannerRouter(deps: AppDeps): Router {
  const router = Router();

  router.get('/scanner/status', async (_req, res) => {
    res.json(ok(await deps.scanner.status()));
  });

  router.get('/scanner/filters', async (_req, res) => {
    res.json(ok(await deps.repos.scanner.getFilters()));
  });

  router.put('/scanner/filters', async (req, res) => {
    const filters = scannerFiltersSchema.parse(req.body);
    const saved = await deps.repos.scanner.updateFilters(filters);
    await deps.repos.logs.append({
      level: 'info',
      source: 'api',
      message: 'Filter pemindai diperbarui',
      context: { scannerEnabled: saved.scannerEnabled, interval: saved.scanIntervalSeconds },
    });
    res.json(ok(saved));
  });

  router.post('/scanner/run', async (_req, res) => {
    try {
      const { queued } = await deps.scanner.trigger();
      res.status(queued ? 202 : 200).json(ok({ queued }));
    } catch (error) {
      if (error instanceof ScannerUnavailableError) {
        throw new AppError(503, 'SCANNER_UNAVAILABLE', 'Pemindai tidak tersedia (Redis mati)');
      }
      throw error;
    }
  });

  router.get('/scanner/sessions', async (_req, res) => {
    res.json(ok(await deps.repos.scanner.listSessions(SESSION_LIST_LIMIT)));
  });

  return router;
}

export function candidatesRouter(deps: AppDeps): Router {
  const router = Router();

  router.get('/candidates', async (req, res) => {
    const query = candidateQuerySchema.parse(req.query);
    const page = await deps.repos.candidates.list(query);
    res.json(ok(page.items, { total: page.total, limit: query.limit, offset: query.offset }));
  });

  router.get('/candidates/:id', async (req, res) => {
    const candidate = await deps.repos.candidates.get(req.params.id);
    if (!candidate) throw new AppError(404, 'CANDIDATE_NOT_FOUND', 'Kandidat tidak ditemukan');
    res.json(ok(candidate));
  });

  /** Human review only changes the candidate status; it never triggers a transaction. */
  router.post('/candidates/:id/reviews', async (req, res) => {
    const review = candidateReviewSchema.parse(req.body);
    const saved = await deps.repos.candidates.addReview(req.params.id, review);
    if (!saved) throw new AppError(404, 'CANDIDATE_NOT_FOUND', 'Kandidat tidak ditemukan');
    res.status(201).json(ok(saved));
  });

  return router;
}
