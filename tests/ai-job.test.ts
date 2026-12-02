import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  AnthropicProvider,
  ClaudeAnalyzer,
  MODEL_PRICES,
  TransientAiError,
  type MessagesClient,
} from '@agen-007/ai';
import { createMemoryRepositories, type Repositories } from '@agen-007/database';
import { DEFAULT_SCANNER_FILTERS, createLogger } from '@agen-007/shared';
import { OfficialXProvider, ProviderRegistry } from '@agen-007/x-connectors';
import { runAiAnalysisJob, shouldAnalyze } from '../apps/worker/src/ai/analyze-job.js';
import { runScan } from '../apps/worker/src/scanner/scan.js';
import { NOW, mockFetch, searchResponse, tweets, users } from './fixtures/x-api.js';
import { TEST_PASSWORD, buildTestApp } from './helpers.js';

const logger = createLogger('test', 'silent');

/** Scans the mocked X fixtures into memory repos; returns the created candidate ids. */
async function seedCandidates(repos: Repositories) {
  const { fn } = mockFetch({
    '/tweets/search/recent': {
      body: searchResponse([tweets.launch, tweets.scam], [users.legit, users.scammer]),
    },
  });
  await repos.scanner.updateFilters({
    ...DEFAULT_SCANNER_FILTERS,
    scannerEnabled: true,
    keywords: ['launch'],
  });
  const created: Array<{ id: string; risk: string }> = [];
  await runScan({
    repos,
    registry: new ProviderRegistry([new OfficialXProvider('s', 'https://api.x.test/2', fn)]),
    logger,
    trigger: 'manual',
    now: () => NOW,
    onCandidateCreated: async (id, analysis) => void created.push({ id, risk: analysis.riskLevel }),
  });
  return created;
}

function analyzerReturning(output: (input: string) => unknown) {
  const client = {
    messages: {
      parse: async (params: { messages: Array<{ content: string }> }) => ({
        model: 'claude-opus-5-5',
        stop_reason: 'end_turn',
        stop_details: null,
        parsed_output: output(params.messages[0]!.content),
        usage: { input_tokens: 900, output_tokens: 300 },
      }),
    },
  } as unknown as MessagesClient;
  return (repos: Repositories) =>
    new ClaudeAnalyzer(
      new AnthropicProvider(
        {
          model: 'claude-opus-5-5',
          maxOutputTokens: 4000,
          effort: 'medium',
          timeoutMs: 1000,
          maxRetries: 0,
        },
        client,
      ),
      repos.ai,
      {
        dailyBudgetMicroUsd: 1_000_000,
        price: MODEL_PRICES['claude-opus-5-5']!,
        maxOutputTokens: 4000,
      },
    );
}

const answerFor = (raw: string, extra: Record<string, unknown> = {}) => {
  const data = JSON.parse(raw.replace('<candidate_data>', '').replace('</candidate_data>', ''));
  return {
    project_name: 'Nova',
    symbol: 'NOVA',
    description: 'Launch announcement.',
    source_account: data.account.username,
    source_post_id: data.post.id,
    launch_intent: true,
    confidence_score: 80,
    risk_score: 15,
    risk_factors: [],
    duplicate_project_suspected: false,
    authorization_status: 'unverified',
    decision: 'pending_review',
    reasoning: 'Evidence based.',
    ...extra,
  };
};

describe('AI analysis job', () => {
  it('only queues plausible candidates and stores AI scores without ever approving', async () => {
    const repos = createMemoryRepositories();
    const created = await seedCandidates(repos);
    expect(created).toHaveLength(2);
    const legit = created.find((c) => c.risk !== 'critical')!;
    const scam = created.find((c) => c.risk === 'critical')!;
    const legitAnalysis = (await repos.candidates.get(legit.id))!.analysis;
    expect(shouldAnalyze(legitAnalysis, 35)).toBe(true);
    expect(shouldAnalyze((await repos.candidates.get(scam.id))!.analysis, 35)).toBe(false);

    const analyzer = analyzerReturning((raw) => answerFor(raw))(repos);
    expect(await runAiAnalysisJob({ repos, analyzer, logger }, legit.id)).toBe('completed');
    const after = (await repos.candidates.get(legit.id))!;
    expect(after).toMatchObject({
      status: 'pending_review',
      aiStatus: 'completed',
      aiScore: 80,
      aiRiskScore: 15,
      aiDecision: 'pending_review',
      authorizationStatus: 'unverified',
    });
    expect(after.aiAnalysis).toMatchObject({ status: 'completed', model: 'claude-opus-5-5' });
    expect((await repos.ai.usageSince(new Date(0))).calls).toBe(1);
  });

  it('marks suspected duplicates and never overwrites a human decision', async () => {
    const repos = createMemoryRepositories();
    const [first, second] = await seedCandidates(repos);
    const dupAnalyzer = analyzerReturning((raw) =>
      answerFor(raw, { duplicate_project_suspected: true }),
    )(repos);
    expect(await runAiAnalysisJob({ repos, analyzer: dupAnalyzer, logger }, first!.id)).toBe(
      'completed',
    );
    expect((await repos.candidates.get(first!.id))!.status).toBe('duplicate');

    await repos.candidates.addReview(second!.id, { decision: 'rejected', note: 'manual' });
    expect(await runAiAnalysisJob({ repos, analyzer: dupAnalyzer, logger }, second!.id)).toBe(
      'already_decided',
    );
    expect((await repos.candidates.get(second!.id))!.status).toBe('rejected');
    expect(await runAiAnalysisJob({ repos, analyzer: dupAnalyzer, logger }, 'missing-id')).toBe(
      'missing',
    );
  });

  it('keeps invalid model output out of the scores and re-throws transient errors for retry', async () => {
    const repos = createMemoryRepositories();
    const [candidate] = await seedCandidates(repos);
    const liar = analyzerReturning((raw) => answerFor(raw, { source_post_id: 'forged' }))(repos);
    expect(await runAiAnalysisJob({ repos, analyzer: liar, logger }, candidate!.id)).toBe(
      'not_completed',
    );
    expect((await repos.candidates.get(candidate!.id))!).toMatchObject({
      aiStatus: 'invalid',
      aiScore: null,
      status: 'pending_review',
    });

    const flaky = {
      analyze: async () => {
        throw new TransientAiError('overloaded');
      },
    } as unknown as ClaudeAnalyzer;
    await expect(
      runAiAnalysisJob({ repos, analyzer: flaky, logger }, candidate!.id),
    ).rejects.toBeInstanceOf(TransientAiError);
    expect((await repos.candidates.get(candidate!.id))!.aiStatus).toBe('retrying');
  });
});

describe('AI API', () => {
  const HOST = '127.0.0.1:4100';
  const CSRF = { 'x-agen-007': '1' };
  async function login(app: ReturnType<typeof buildTestApp>['app']) {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Host', HOST)
      .set(CSRF)
      .send({ password: TEST_PASSWORD });
    return res.headers['set-cookie']![0]!.split(';')[0]!;
  }

  it('reports waiting_for_credentials and refuses manual analysis while AI is off', async () => {
    const { app } = buildTestApp();
    const cookie = await login(app);
    const status = await request(app).get('/api/ai/status').set('Host', HOST).set('Cookie', cookie);
    expect(status.body.data).toMatchObject({
      enabled: false,
      state: 'waiting_for_credentials',
      model: 'claude-opus-5-5',
      today: { calls: 0, costMicroUsd: 0 },
    });
    expect(JSON.stringify(status.body)).not.toMatch(/sk-ant|api_key|apiKey"/i);
    const analyze = await request(app)
      .post('/api/candidates/x/analyze')
      .set('Host', HOST)
      .set(CSRF)
      .set('Cookie', cookie);
    expect(analyze.status).toBe(409);
  });
});
