import { serialize } from 'cookie';
import { Router } from 'express';
import { AppError, loginSchema, ok } from '@agen-007/shared';
import { AttemptLimiter, SESSION_COOKIE, verifyPassword } from '../auth.js';
import type { AppDeps } from '../deps.js';
import { readSessionToken } from '../middleware/security.js';

const MAX_LOGIN_ATTEMPTS = 5;
const LOGIN_WINDOW_MS = 15 * 60_000;

export function authRouter(deps: AppDeps): Router {
  const router = Router();
  const limiter = new AttemptLimiter(MAX_LOGIN_ATTEMPTS, LOGIN_WINDOW_MS);

  const cookie = (value: string, maxAgeSeconds: number) =>
    serialize(SESSION_COOKIE, value, {
      httpOnly: true,
      sameSite: 'strict',
      // Served over plain http on loopback, so `secure` cannot be set.
      secure: false,
      path: '/',
      maxAge: maxAgeSeconds,
    });

  router.post('/login', (req, res) => {
    const clientKey = req.ip ?? 'unknown';
    const retryAfter = limiter.hit(clientKey);
    if (retryAfter !== null) {
      res.setHeader('Retry-After', String(retryAfter));
      throw new AppError(429, 'TOO_MANY_ATTEMPTS', 'Terlalu banyak percobaan, coba lagi nanti');
    }
    const { password } = loginSchema.parse(req.body);
    if (!verifyPassword(password, deps.config.auth.passwordHash)) {
      deps.logger.warn({ ip: clientKey }, 'login failed');
      throw new AppError(401, 'INVALID_PASSWORD', 'Password salah');
    }
    limiter.reset(clientKey);
    const { token, expiresAt } = deps.sessions.issue();
    res.setHeader('Set-Cookie', cookie(token, Math.floor(deps.config.auth.sessionTtlMs / 1000)));
    deps.logger.info('login succeeded');
    res.json(ok({ authenticated: true, expiresAt: new Date(expiresAt).toISOString() }));
  });

  router.post('/logout', (req, res) => {
    deps.sessions.revoke(readSessionToken(req.headers.cookie));
    res.setHeader('Set-Cookie', cookie('', 0));
    res.json(ok({ authenticated: false }));
  });

  router.get('/session', (req, res) => {
    const session = deps.sessions.verify(readSessionToken(req.headers.cookie));
    res.json(
      ok({
        authenticated: Boolean(session),
        expiresAt: session ? new Date(session.exp).toISOString() : null,
      }),
    );
  });

  return router;
}
