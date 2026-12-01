import { Router } from 'express';
import { getMontraStatus } from '@agen-007/montra';
import { getXConnectorStatus } from '@agen-007/x-connectors';
import { ok, type HealthReport, type ServiceState } from '@agen-007/shared';
import type { AppDeps } from '../deps.js';

const state = (up: boolean): ServiceState => (up ? 'up' : 'down');

export async function buildHealthReport(deps: AppDeps): Promise<HealthReport> {
  const [database, redis, rpc] = await Promise.all([
    deps.probes.database(),
    deps.probes.redis(),
    deps.probes.rpc(),
  ]);
  const checks = { database: state(database), redis: state(redis), rpc };
  const degraded = Object.values(checks).includes('down');
  return {
    status: degraded ? 'degraded' : 'ok',
    service: 'api',
    uptimeSeconds: Math.round((Date.now() - deps.startedAt) / 1000),
    checks,
  };
}

/** Public routes: liveness and readiness. They expose no configuration details. */
export function healthRouter(deps: AppDeps): Router {
  const router = Router();
  router.get('/health', async (_req, res) => {
    res.json(ok(await buildHealthReport(deps)));
  });
  router.get('/health/ready', async (_req, res) => {
    const report = await buildHealthReport(deps);
    const ready = report.checks.database === 'up';
    res.status(ready ? 200 : 503).json(ok({ ready, checks: report.checks }));
  });
  return router;
}

/** Authenticated: which integrations are configured (booleans only, never secrets). */
export function integrationsRouter(deps: AppDeps): Router {
  const router = Router();
  router.get('/integrations', (_req, res) => {
    const { chain, montra, x } = deps.config;
    res.json(
      ok({
        rpc: { configured: Boolean(chain.rpcUrl), chainId: chain.chainId },
        montra: getMontraStatus(montra),
        x: getXConnectorStatus(x),
      }),
    );
  });
  return router;
}
