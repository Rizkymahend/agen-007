import { describe, expect, it } from 'vitest';
import { AttemptLimiter, SessionManager, verifyPassword } from '../apps/api/src/auth.js';
import { hashPassword } from './helpers.js';

describe('verifyPassword', () => {
  const stored = hashPassword('s3cret-password');

  it('accepts the right password and rejects others', () => {
    expect(verifyPassword('s3cret-password', stored)).toBe(true);
    expect(verifyPassword('wrong', stored)).toBe(false);
  });

  it('rejects malformed stored hashes', () => {
    expect(verifyPassword('x', 'bcrypt$abc$def')).toBe(false);
    expect(verifyPassword('x', 'scrypt$abc$00')).toBe(false);
  });
});

describe('SessionManager', () => {
  it('issues tokens that verify until expiry', () => {
    let now = 1_000;
    const sessions = new SessionManager('k'.repeat(40), 500, () => now);
    const { token } = sessions.issue();
    expect(sessions.verify(token)).not.toBeNull();
    now = 1_600;
    expect(sessions.verify(token)).toBeNull();
  });

  it('rejects tampered tokens and tokens signed with another secret', () => {
    const a = new SessionManager('a'.repeat(40), 10_000);
    const b = new SessionManager('b'.repeat(40), 10_000);
    const { token } = a.issue();
    expect(b.verify(token)).toBeNull();
    expect(a.verify(`${token}x`)).toBeNull();
    expect(a.verify('garbage')).toBeNull();
    expect(a.verify(undefined)).toBeNull();
  });

  it('revokes tokens on logout', () => {
    const sessions = new SessionManager('k'.repeat(40), 10_000);
    const { token } = sessions.issue();
    sessions.revoke(token);
    expect(sessions.verify(token)).toBeNull();
  });
});

describe('AttemptLimiter', () => {
  it('blocks after the max and resets after the window', () => {
    let now = 0;
    const limiter = new AttemptLimiter(2, 1000, () => now);
    expect(limiter.hit('ip')).toBeNull();
    expect(limiter.hit('ip')).toBeNull();
    expect(limiter.hit('ip')).toBe(1);
    now = 1001;
    expect(limiter.hit('ip')).toBeNull();
  });
});
