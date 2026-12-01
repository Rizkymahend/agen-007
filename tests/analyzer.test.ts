import { describe, expect, it } from 'vitest';
import { analyzeCandidate, isProjectSignal } from '@agen-007/analyzer';
import type { XPostData } from '@agen-007/shared';
import { mapUser } from '@agen-007/x-connectors';
import { DAY_MS, NOW, TOKEN, users } from './fixtures/x-api.js';

const post = (text: string, offsetMs = 0): XPostData => ({
  xPostId: String(Math.random()),
  authorXUserId: '1',
  text,
  lang: 'en',
  postedAt: new Date(NOW - offsetMs).toISOString(),
  metrics: null,
  url: 'https://x.com/i/status/1',
});

const history = Array.from({ length: 12 }, (_, i) => post('daily update', i * 2 * DAY_MS));
const base = {
  accountPosts: history,
  duplicateContentCount: 0,
  duplicateOf: null,
  sameTokenOtherAccounts: 0,
  now: NOW,
};

describe('analyzeCandidate', () => {
  it('scores an established account announcing a launch as reviewable and low risk', () => {
    const a = analyzeCandidate({
      ...base,
      post: post(`$NOVA fair launch is now live. Contract address: ${TOKEN} https://nova.example`),
      account: mapUser(users.legit),
    });
    expect(a).toMatchObject({
      riskLevel: 'low',
      recommendation: 'review',
      projectName: 'NOVA',
      tokenAddress: TOKEN,
      actionable: false,
    });
    expect(a.score).toBeGreaterThanOrEqual(60);
    expect(isProjectSignal(a)).toBe(true);
  });

  it('flags scam phrasing, brand-new accounts and impersonation as critical', () => {
    const a = analyzeCandidate({
      ...base,
      accountPosts: [],
      post: post(`$NOVA launch! guaranteed 100x, connect wallet and claim now ${TOKEN}`),
      account: mapUser(users.scammer),
      duplicateOf: { username: 'novaprotocol', reason: 'similar_username' },
      duplicateContentCount: 2,
      sameTokenOtherAccounts: 1,
    });
    expect(a.riskLevel).toBe('critical');
    expect(a.recommendation).toBe('ignore');
    const codes = a.indicators.map((i) => i.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        'scam_phrase',
        'new_account',
        'impersonation',
        'duplicate_content',
        'shared_token',
        'follow_farming',
      ]),
    );
    expect(a.actionable).toBe(false);
  });

  it('detects posting bursts and does not treat chatter as a project signal', () => {
    const burst = Array.from({ length: 10 }, (_, i) => post('buy buy buy', i * 60_000));
    const a = analyzeCandidate({
      ...base,
      accountPosts: burst,
      post: post('gm everyone, nice weather today'),
      account: mapUser(users.legit),
    });
    expect(a.indicators.map((i) => i.code)).toContain('posting_burst');
    expect(isProjectSignal(a)).toBe(false);
  });

  it('keeps neutral scores and notes when provider metrics are missing', () => {
    const account = {
      ...mapUser(users.legit),
      accountCreatedAt: null,
      postCount: null,
      followers: null,
      following: null,
    };
    const a = analyzeCandidate({ ...base, post: post(`launch ${TOKEN}`), account });
    expect(a.indicators.map((i) => i.code)).toContain('unknown_age');
    expect(a.dimensions.accountHistory).toBe(45);
  });
});
