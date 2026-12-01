import { createHmac, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE = 'agen007_session';
const SCRYPT_KEY_LENGTH = 64;

/** Verifies a password against a `scrypt$<salt>$<hash>` string in constant time. */
export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, salt, hashHex] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  if (expected.length !== SCRYPT_KEY_LENGTH) return false;
  const actual = scryptSync(password, salt, SCRYPT_KEY_LENGTH);
  return timingSafeEqual(actual, expected);
}

interface SessionPayload {
  sid: string;
  exp: number;
}

/**
 * Stateless HMAC-signed session tokens. Revocation (logout) is tracked in memory,
 * which is acceptable for a single-process localhost app: a restart only
 * forgets revocations of tokens that would expire anyway.
 */
export class SessionManager {
  private revoked = new Map<string, number>();

  constructor(
    private readonly secret: string,
    private readonly ttlMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  issue(): { token: string; expiresAt: number } {
    const payload: SessionPayload = { sid: randomUUID(), exp: this.now() + this.ttlMs };
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    return { token: `${body}.${this.sign(body)}`, expiresAt: payload.exp };
  }

  verify(token: string | undefined): SessionPayload | null {
    if (!token) return null;
    const [body, signature] = token.split('.');
    if (!body || !signature) return null;
    const expected = Buffer.from(this.sign(body));
    const given = Buffer.from(signature);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;

    let payload: SessionPayload;
    try {
      payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionPayload;
    } catch {
      return null;
    }
    if (typeof payload.sid !== 'string' || typeof payload.exp !== 'number') return null;
    if (payload.exp <= this.now() || this.revoked.has(payload.sid)) return null;
    return payload;
  }

  revoke(token: string | undefined): void {
    const payload = this.verify(token);
    if (!payload) return;
    this.pruneRevoked();
    this.revoked.set(payload.sid, payload.exp);
  }

  private pruneRevoked(): void {
    const now = this.now();
    for (const [sid, exp] of this.revoked) if (exp <= now) this.revoked.delete(sid);
  }

  private sign(body: string): string {
    return createHmac('sha256', this.secret).update(body).digest('base64url');
  }
}

/** Fixed-window attempt counter keyed by client IP. */
export class AttemptLimiter {
  private attempts = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  /** Returns seconds until retry when blocked, otherwise null. */
  hit(key: string): number | null {
    const now = this.now();
    const current = this.attempts.get(key);
    const entry =
      !current || current.resetAt <= now
        ? { count: 1, resetAt: now + this.windowMs }
        : { count: current.count + 1, resetAt: current.resetAt };
    this.attempts.set(key, entry);
    return entry.count > this.max ? Math.ceil((entry.resetAt - now) / 1000) : null;
  }

  reset(key: string): void {
    this.attempts.delete(key);
  }
}
