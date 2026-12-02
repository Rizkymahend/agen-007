import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { ZodError } from 'zod';
import { AppError, fail } from '@agen-007/shared';
import type { AppDeps } from './deps.js';
import { csrfGuard, loopbackHostGuard, requireAuth } from './middleware/security.js';
import { agentRouter } from './routes/agent.js';
import { aiRouter } from './routes/ai.js';
import { authRouter } from './routes/auth.js';
import { candidatesRouter, scannerRouter } from './routes/scanner.js';
import { healthRouter, integrationsRouter } from './routes/system.js';
import { walletsRouter } from './routes/wallets.js';

const JSON_BODY_LIMIT = '32kb';

export function createApp(deps: AppDeps): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', false);

  app.use(helmet());
  app.use(loopbackHostGuard);
  app.use(express.json({ limit: JSON_BODY_LIMIT }));
  app.use((req, res, next) => {
    const started = process.hrtime.bigint();
    res.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      deps.logger.debug(
        { method: req.method, url: req.originalUrl, status: res.statusCode, ms },
        'http',
      );
    });
    next();
  });

  const api = express.Router();
  api.use(csrfGuard(deps.config.web.origins));
  api.use(healthRouter(deps));
  api.use('/auth', authRouter(deps));
  api.use(requireAuth(deps.sessions));
  api.use(integrationsRouter(deps));
  api.use(agentRouter(deps));
  api.use(walletsRouter(deps));
  api.use(scannerRouter(deps));
  api.use(candidatesRouter(deps));
  api.use(aiRouter(deps));
  app.use('/api', api);

  app.use((_req, _res, next) => next(new AppError(404, 'NOT_FOUND', 'Endpoint tidak ditemukan')));
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof AppError) {
      res.status(error.status).json(fail(error.code, error.message));
      return;
    }
    if (error instanceof ZodError) {
      const message = error.issues
        .map((i) => `${i.path.join('.') || 'body'}: ${i.message}`)
        .join('; ');
      res.status(400).json(fail('VALIDATION_ERROR', message));
      return;
    }
    if (error instanceof SyntaxError && 'body' in error) {
      res.status(400).json(fail('INVALID_JSON', 'Body JSON tidak valid'));
      return;
    }
    if (error instanceof Error && error.name === 'PrismaClientInitializationError') {
      deps.logger.warn('database unavailable');
      res.status(503).json(fail('DATABASE_UNAVAILABLE', 'Database tidak tersedia'));
      return;
    }
    deps.logger.error({ err: error }, 'unhandled request error');
    res.status(500).json(fail('INTERNAL_ERROR', 'Terjadi kesalahan internal'));
  });

  return app;
}
