import { Router } from 'express';
import { logQuerySchema, ok, paginationSchema, settingsSchema } from '@agen-007/shared';
import type { AppDeps } from '../deps.js';

export function agentRouter(deps: AppDeps): Router {
  const router = Router();

  router.get('/agent/status', async (_req, res) => {
    res.json(ok(await deps.agentStatus()));
  });

  router.get('/settings', async (_req, res) => {
    res.json(ok(await deps.repos.settings.get()));
  });

  router.put('/settings', async (req, res) => {
    const next = settingsSchema.parse(req.body);
    const saved = await deps.repos.settings.update(next);
    await deps.repos.logs.append({
      level: 'info',
      source: 'api',
      message: 'Pengaturan agen diperbarui',
      context: { agentEnabled: saved.agentEnabled },
    });
    res.json(ok(saved));
  });

  router.get('/logs', async (req, res) => {
    const query = logQuerySchema.parse(req.query);
    const page = await deps.repos.logs.list(query);
    res.json(ok(page.items, { total: page.total, limit: query.limit, offset: query.offset }));
  });

  router.get('/transactions', async (req, res) => {
    const query = paginationSchema.parse(req.query);
    const page = await deps.repos.transactions.list(query);
    res.json(ok(page.items, { total: page.total, limit: query.limit, offset: query.offset }));
  });

  return router;
}
