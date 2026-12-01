import { parse as parseCookie } from 'cookie';
import type { NextFunction, Request, Response } from 'express';
import { isLoopbackHost } from '@agen-007/config';
import { AppError } from '@agen-007/shared';
import { SESSION_COOKIE, type SessionManager } from '../auth.js';

/** Header the dashboard sends on every mutating request; cross-site forms cannot set it. */
export const CSRF_HEADER = 'x-agen-007';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function hostnameOf(hostHeader: string | undefined): string | null {
  if (!hostHeader) return null;
  try {
    return new URL(`http://${hostHeader}`).hostname.replace(/^\[|\]$/g, '');
  } catch {
    return null;
  }
}

/** Blocks DNS-rebinding: only loopback Host headers are served. */
export function loopbackHostGuard(req: Request, _res: Response, next: NextFunction): void {
  const hostname = hostnameOf(req.headers.host);
  if (!hostname || !isLoopbackHost(hostname)) {
    throw new AppError(403, 'HOST_NOT_ALLOWED', 'Host tidak diizinkan');
  }
  next();
}

export function csrfGuard(allowedOrigins: string[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (SAFE_METHODS.has(req.method)) return next();
    const origin = req.headers.origin;
    if (origin && !allowedOrigins.includes(origin)) {
      throw new AppError(403, 'ORIGIN_NOT_ALLOWED', 'Origin tidak diizinkan');
    }
    if (req.headers[CSRF_HEADER] !== '1') {
      throw new AppError(403, 'CSRF_HEADER_MISSING', 'Header keamanan tidak ada');
    }
    next();
  };
}

export const readSessionToken = (cookieHeader: string | undefined): string | undefined =>
  cookieHeader ? parseCookie(cookieHeader)[SESSION_COOKIE] : undefined;

export function requireAuth(sessions: SessionManager) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!sessions.verify(readSessionToken(req.headers.cookie))) {
      throw new AppError(401, 'UNAUTHORIZED', 'Silakan login terlebih dahulu');
    }
    next();
  };
}
