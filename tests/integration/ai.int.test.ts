import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createPrismaRepositories } from '@agen-007/database';
import { DEFAULT_SCANNER_FILTERS, createLogger } from '@agen-007/shared';
import { OfficialXProvider, ProviderRegistry } from '@agen-007/x-connectors';
import { runScan } from '../../apps/worker/src/scanner/scan.js';
import { NOW, mockFetch, searchResponse, tweets, users } from '../fixtures/x-api.js';
import { integrationEnv, resetTestSchema } from './env.js';

const { databaseUrl } = integrationEnv();
const repos = createPrismaRepositories(databaseUrl);
afterAll(() => repos.close());
beforeEach(() => resetTestSchema(databaseUrl));

async function seedCandidate() {
  const { fn } = mockFetch({
    '/tweets/search/recent': { body: searchResponse([tweets.launch], [users.legit]) },
  });
  await repos.scanner.updateFilters({
    ...DEFAULT_SCANNER_FILTERS,
    scannerEnabled: true,
    keywords: ['launch'],
  });
  const ids: string[] = [];
  await runScan({
    repos,
    registry: new ProviderRegistry([new OfficialXProvider('s', 'https://api.x.test/2', fn)]),
    logger: createLogger('integration', 'silent'),
    trigger: 'manual',
    now: () => NOW,
    onCandidateCreated: async (id) => void ids.push(id),
  });
  return ids[0]!;
}

const output = {
  project_name: 'Nova',
  symbol: 'NOVA',
  description: 'd',
  source_account: 'novaprotocol',
  source_post_id: '9001',
  launch_intent: true,
  confidence_score: 70,
  risk_score: 10,
  risk_factors: [],
  duplicate_project_suspected: false,
  authorization_status: 'unverified' as const,
  decision: 'pending_review' as const,
  reasoning: 'r',
};

describe('AI persistence on real Postgres', () => {
  it('stores analyses + usage in integer micro-USD and enforces unique cache keys', async () => {
    const candidateId = await seedCandidate();
    const base = {
      candidateId,
      model: 'claude-opus-5-5',
      promptVersion: 'candidate-v1',
      errors: [],
    };
    await repos.ai.saveAnalysis({
      ...base,
      cacheKey: 'k1',
      status: 'completed',
      output,
      costMicroUsd: 9_600,
    });
    await repos.ai.saveAnalysis({
      ...base,
      cacheKey: null,
      status: 'invalid',
      output: null,
      errors: ['x'],
      costMicroUsd: 100,
    });
    await repos.ai.saveAnalysis({
      ...base,
      cacheKey: null,
      status: 'refused',
      output: null,
      costMicroUsd: 0,
    });
    await expect(
      repos.ai.saveAnalysis({
        ...base,
        cacheKey: 'k1',
        status: 'completed',
        output,
        costMicroUsd: 1,
      }),
    ).rejects.toThrow();
    expect((await repos.ai.findCompletedByCacheKey('k1'))?.output).toMatchObject({
      symbol: 'NOVA',
    });

    for (const cost of [9_600, 100]) {
      await repos.ai.recordUsage({
        provider: 'anthropic',
        model: 'claude-opus-5-5',
        kind: 'candidate_analysis',
        candidateId,
        inputTokens: 900,
        outputTokens: 300,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        costMicroUsd: cost,
        status: 'completed',
      });
    }
    expect(await repos.ai.spentMicroUsdSince(new Date(Date.now() - 60_000))).toBe(9_700);
    expect(await repos.ai.usageSince(new Date(0))).toEqual({
      calls: 2,
      inputTokens: 1800,
      outputTokens: 600,
      costMicroUsd: 9_700,
    });
    expect((await repos.candidates.get(candidateId))!.aiAnalysis?.status).toBe('refused');
  });

  it('applies AI results but never overrides a human decision', async () => {
    const candidateId = await seedCandidate();
    const update = {
      aiStatus: 'completed',
      aiScore: 70,
      aiRiskScore: 10,
      aiDecision: 'pending_review',
    };
    expect(
      await repos.candidates.applyAiResult(candidateId, { ...update, status: 'pending_review' }),
    ).toBe(true);
    expect((await repos.candidates.get(candidateId))!).toMatchObject({
      status: 'pending_review',
      aiScore: 70,
    });

    await repos.candidates.addReview(candidateId, { decision: 'archived', note: '' });
    await repos.candidates.applyAiResult(candidateId, {
      ...update,
      aiScore: 5,
      status: 'duplicate',
    });
    expect((await repos.candidates.get(candidateId))!).toMatchObject({
      status: 'archived',
      aiScore: 5,
    });
    expect(
      await repos.candidates.applyAiResult('00000000-0000-0000-0000-000000000000', update),
    ).toBe(false);
  });
});
