import { describe, expect, it } from 'vitest';
import type { XProfile } from '@agen-007/shared';
import {
  AuthError,
  NoProviderAvailableError,
  ProviderError,
  ProviderRegistry,
  RateLimitError,
  contentHash,
  detectLanguage,
  extractEntities,
  findDuplicateAccount,
  levenshtein,
  normalizeTimestamp,
  resolveLanguage,
  type XProvider,
} from '@agen-007/x-connectors';

describe('normalization', () => {
  it('normalizes timestamps from several formats to UTC ISO', () => {
    expect(normalizeTimestamp('2026-12-02T19:00:00+07:00')).toBe('2026-12-02T12:00:00.000Z');
    expect(normalizeTimestamp(1_764_676_800)).toBe('2025-12-02T12:00:00.000Z');
    expect(normalizeTimestamp('1764676800000')).toBe('2025-12-02T12:00:00.000Z');
    expect(normalizeTimestamp('Wed Oct 10 20:19:24 +0000 2018')).toBe('2018-10-10T20:19:24.000Z');
    expect(normalizeTimestamp('not a date')).toBeNull();
    expect(normalizeTimestamp(null)).toBeNull();
  });

  it('detects languages and prefers real provider tags', () => {
    expect(detectLanguage('the launch is live now and we are ready for you')).toBe('en');
    expect(detectLanguage('kami sudah rilis token ini untuk komunitas yang setia')).toBe('id');
    expect(detectLanguage('トークンのローンチです')).toBe('ja');
    expect(detectLanguage('$NOVA 🚀')).toBe('und');
    expect(resolveLanguage('pt-BR', 'whatever')).toBe('pt');
    expect(resolveLanguage('und', 'ini token yang kami luncurkan untuk kita')).toBe('id');
  });

  it('hashes content so trivial variations collide', () => {
    const a = contentHash('NEW $NOVA launch!!! https://t.co/abc @someone');
    const b = contentHash('new $nova   launch https://t.co/xyz');
    expect(a).toBe(b);
    expect(a).not.toBe(contentHash('another post'));
  });

  it('extracts addresses, cashtags and urls', () => {
    const e = extractEntities(
      '$nova $NOVA 0x52908400098527886e0f7030069857d2e4169ee7 https://a.b/c',
    );
    expect(e.cashtags).toEqual(['NOVA']);
    expect(e.addresses).toHaveLength(1);
    expect(e.urls).toEqual(['https://a.b/c']);
  });
});

const profile = (o: Partial<XProfile>): XProfile => ({
  xUserId: '1',
  username: 'novaprotocol',
  displayName: 'Nova Protocol',
  description: '',
  followers: 100,
  following: 10,
  postCount: 100,
  accountCreatedAt: '2020-01-01T00:00:00.000Z',
  verified: false,
  profileUrl: 'https://x.com/novaprotocol',
  ...o,
});

describe('duplicate account detection', () => {
  const original = profile({});

  it('computes edit distance', () => {
    expect(levenshtein('kitten', 'sitting')).toBe(3);
    expect(levenshtein('same', 'same')).toBe(0);
  });

  it('flags look-alike handles and copied display names of older accounts', () => {
    const lookalike = profile({
      xUserId: '2',
      username: 'nova_pr0tocol',
      displayName: 'Nova Official',
      accountCreatedAt: '2026-11-30T00:00:00Z',
    });
    expect(findDuplicateAccount(lookalike, [original])?.reason).toBe('similar_username');
    const sameName = profile({
      xUserId: '3',
      username: 'totallydifferent',
      accountCreatedAt: '2026-11-30T00:00:00Z',
    });
    expect(findDuplicateAccount(sameName, [original])?.reason).toBe('same_display_name');
  });

  it('ignores the same account and does not flag the original as a copy of a newer one', () => {
    expect(findDuplicateAccount(original, [original])).toBeNull();
    const newer = profile({
      xUserId: '2',
      username: 'nova_pr0tocol',
      accountCreatedAt: '2026-11-30T00:00:00Z',
    });
    expect(findDuplicateAccount(original, [newer])).toBeNull();
  });
});

const fakeProvider = (name: string, impl: () => Promise<unknown>): XProvider => ({
  name,
  kind: 'official',
  searchRecent: impl as XProvider['searchRecent'],
  getProfile: impl as XProvider['getProfile'],
  getUserPosts: impl as XProvider['getUserPosts'],
});

describe('ProviderRegistry', () => {
  it('falls back to the next provider on rate limit and tracks health', async () => {
    let now = 1_000;
    const limited = fakeProvider('a', async () => {
      throw new RateLimitError('a', new Date(now + 60_000));
    });
    const healthy = fakeProvider('b', async () => 'ok');
    const registry = new ProviderRegistry([limited, healthy], () => now);

    const { result, provider } = await registry.run((p) => p.getProfile('x'));
    expect(result).toBe('ok');
    expect(provider.name).toBe('b');
    const [a, b] = registry.snapshot();
    expect(a).toMatchObject({ status: 'rate_limited', requestsFailed: 1 });
    expect(b).toMatchObject({ status: 'up', requestsOk: 1 });
    expect(registry.available().map((p) => p.name)).toEqual(['b']);

    now += 61_000;
    expect(registry.available().map((p) => p.name)).toEqual(['a', 'b']);
  });

  it('marks providers down after repeated failures or auth errors', async () => {
    const flaky = fakeProvider('f', async () => {
      throw new ProviderError('f', 'HTTP 500', 500);
    });
    const registry = new ProviderRegistry([flaky]);
    for (let i = 0; i < 3; i++) await registry.run((p) => p.getProfile('x')).catch(() => undefined);
    expect(registry.snapshot()[0]?.status).toBe('down');
    await expect(registry.run((p) => p.getProfile('x'))).rejects.toBeInstanceOf(
      NoProviderAvailableError,
    );

    const denied = new ProviderRegistry([
      fakeProvider('d', async () => {
        throw new AuthError('d', 'no');
      }),
    ]);
    await denied.run((p) => p.getProfile('x')).catch(() => undefined);
    expect(denied.snapshot()[0]?.status).toBe('down');
  });
});
