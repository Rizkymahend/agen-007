import { describe, expect, it } from 'vitest';
import { createMemoryRepositories } from '@agen-007/database';
import { canonicalHandle, dedupePrefix, dedupePrefixPattern } from '@agen-007/shared';
import { findDuplicateAccount } from '@agen-007/x-connectors';

const base = {
  description: '',
  followers: 1,
  following: 1,
  postCount: 1,
  verified: false,
  profileUrl: 'x',
};

describe('canonical handles', () => {
  it('maps separators and look-alike digits the same way everywhere', () => {
    expect(canonicalHandle('_N0va_Pr0toc0l')).toBe('novaprotocol');
    expect(dedupePrefix('n0va')).toBe('nova');
    expect(dedupePrefix('5c4m')).toBe('sc4m');
  });

  it('builds a regex that matches exactly the raw handles with that canonical prefix', () => {
    const pattern = new RegExp(dedupePrefixPattern('nova'), 'i');
    for (const yes of ['novaprotocol', '_n0va_x', 'N_O_V_A', 'n0vaa']) {
      expect(pattern.test(yes), yes).toBe(true);
    }
    for (const no of ['nvaprotocol', 'xnova', 'n2va']) expect(pattern.test(no), no).toBe(false);
    expect(() => dedupePrefixPattern("a'; drop")).toThrow();
  });

  it('shortlists digit look-alikes in the first characters (regression)', async () => {
    const repos = createMemoryRepositories();
    await repos.x.upsertSource({
      name: 'p',
      kind: 'official',
      status: 'up',
      lastError: null,
      lastCheckedAt: null,
      rateLimitResetAt: null,
      requestsOk: 0,
      requestsFailed: 0,
    });
    const original = {
      ...base,
      xUserId: '1',
      username: 'novaprotocol',
      displayName: 'Original',
      accountCreatedAt: '2020-01-01T00:00:00Z',
    };
    await repos.x.upsertAccount(original, 'p');
    const copy = {
      ...base,
      xUserId: '2',
      username: 'n0vaprotocol',
      displayName: 'Copy',
      accountCreatedAt: '2026-11-30T00:00:00Z',
    };

    const shortlist = await repos.x.findDedupeCandidates(copy);
    expect(shortlist.map((a) => a.username)).toEqual(['novaprotocol']);
    expect(findDuplicateAccount(copy, shortlist)?.reason).toBe('similar_username');
  });
});
