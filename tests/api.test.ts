import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { TEST_PASSWORD, buildTestApp } from './helpers.js';

const HOST = '127.0.0.1:4100';
const CSRF = { 'x-agen-007': '1' };
const ADDRESS = '0x52908400098527886e0f7030069857d2e4169ee7';

async function login(app: ReturnType<typeof buildTestApp>['app']): Promise<string> {
  const res = await request(app)
    .post('/api/auth/login')
    .set('Host', HOST)
    .set(CSRF)
    .send({ password: TEST_PASSWORD });
  expect(res.status).toBe(200);
  const cookie = res.headers['set-cookie']?.[0];
  expect(cookie).toMatch(/agen007_session=.+HttpOnly/i);
  expect(cookie).toMatch(/SameSite=Strict/i);
  return cookie!.split(';')[0]!;
}

describe('security guards', () => {
  it('rejects non-loopback Host headers (DNS rebinding)', async () => {
    const { app } = buildTestApp();
    const res = await request(app).get('/api/health').set('Host', 'evil.example.com');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('HOST_NOT_ALLOWED');
  });

  it('rejects mutating requests without the CSRF header', async () => {
    const { app } = buildTestApp();
    const res = await request(app)
      .post('/api/auth/login')
      .set('Host', HOST)
      .send({ password: 'x' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_HEADER_MISSING');
  });

  it('rejects foreign origins', async () => {
    const { app } = buildTestApp();
    const res = await request(app)
      .post('/api/auth/login')
      .set('Host', HOST)
      .set('Origin', 'https://evil.example.com')
      .set(CSRF)
      .send({ password: 'x' });
    expect(res.body.error.code).toBe('ORIGIN_NOT_ALLOWED');
  });

  it('requires auth for protected routes', async () => {
    const { app } = buildTestApp();
    const res = await request(app).get('/api/settings').set('Host', HOST);
    expect(res.status).toBe(401);
  });
});

describe('health', () => {
  it('reports real probe results without auth', async () => {
    const { app } = buildTestApp();
    const res = await request(app).get('/api/health').set('Host', HOST);
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('degraded');
    expect(res.body.data.checks).toEqual({ database: 'up', redis: 'down', rpc: 'disabled' });
  });

  it('readiness returns 503 when the database is down', async () => {
    const { app } = buildTestApp({
      probes: {
        database: async () => false,
        redis: async () => false,
        rpc: async () => 'disabled',
      },
    });
    const res = await request(app).get('/api/health/ready').set('Host', HOST);
    expect(res.status).toBe(503);
  });
});

describe('auth flow', () => {
  it('rejects a wrong password and rate-limits repeated failures', async () => {
    const { app } = buildTestApp();
    const attempt = () =>
      request(app).post('/api/auth/login').set('Host', HOST).set(CSRF).send({ password: 'nope' });
    for (let i = 0; i < 5; i++) expect((await attempt()).status).toBe(401);
    const blocked = await attempt();
    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBeDefined();
  });

  it('logs in, reports session, and logs out', async () => {
    const { app } = buildTestApp();
    const cookie = await login(app);
    const session = await request(app)
      .get('/api/auth/session')
      .set('Host', HOST)
      .set('Cookie', cookie);
    expect(session.body.data.authenticated).toBe(true);

    await request(app).post('/api/auth/logout').set('Host', HOST).set(CSRF).set('Cookie', cookie);
    const after = await request(app).get('/api/settings').set('Host', HOST).set('Cookie', cookie);
    expect(after.status).toBe(401);
  });
});

describe('authenticated endpoints', () => {
  it('reads and validates settings', async () => {
    const { app } = buildTestApp();
    const cookie = await login(app);
    const agent = () => request(app);

    const initial = await agent().get('/api/settings').set('Host', HOST).set('Cookie', cookie);
    expect(initial.body.data.agentEnabled).toBe(false);

    const next = { agentEnabled: true, pollIntervalSeconds: 15, maxGasGwei: null, notes: 'uji' };
    const saved = await agent()
      .put('/api/settings')
      .set('Host', HOST)
      .set(CSRF)
      .set('Cookie', cookie)
      .send(next);
    expect(saved.body.data).toEqual(next);

    const bad = await agent()
      .put('/api/settings')
      .set('Host', HOST)
      .set(CSRF)
      .set('Cookie', cookie)
      .send({ ...next, pollIntervalSeconds: 1 });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');

    const logs = await agent().get('/api/logs').set('Host', HOST).set('Cookie', cookie);
    expect(logs.body.meta.total).toBe(1);
  });

  it('manages the wallet registry with checksummed, unique addresses', async () => {
    const { app } = buildTestApp();
    const cookie = await login(app);
    const post = (body: object) =>
      request(app)
        .post('/api/wallets')
        .set('Host', HOST)
        .set(CSRF)
        .set('Cookie', cookie)
        .send(body);

    const created = await post({ label: 'Utama', address: ADDRESS });
    expect(created.status).toBe(201);
    expect(created.body.data.address).toBe('0x52908400098527886E0F7030069857D2E4169EE7');
    expect(created.body.data.watchOnly).toBe(true);

    expect(
      (await post({ label: 'Dup', address: ADDRESS.toUpperCase().replace('0X', '0x') })).status,
    ).toBe(409);
    expect((await post({ label: 'Buruk', address: '0x123' })).status).toBe(400);
    expect((await post({ label: 'X', address: ADDRESS, privateKey: 'nope' })).status).toBe(400);

    const id = created.body.data.id as string;
    const renamed = await request(app)
      .patch(`/api/wallets/${id}`)
      .set('Host', HOST)
      .set(CSRF)
      .set('Cookie', cookie)
      .send({ label: 'Baru' });
    expect(renamed.body.data.label).toBe('Baru');

    const del = await request(app)
      .delete(`/api/wallets/${id}`)
      .set('Host', HOST)
      .set(CSRF)
      .set('Cookie', cookie);
    expect(del.status).toBe(200);
    const missing = await request(app)
      .delete(`/api/wallets/${id}`)
      .set('Host', HOST)
      .set(CSRF)
      .set('Cookie', cookie);
    expect(missing.status).toBe(404);
  });

  it('refuses balance lookups when no RPC is configured instead of faking data', async () => {
    const { app } = buildTestApp();
    const cookie = await login(app);
    const res = await request(app)
      .get(`/api/wallets/balance/${ADDRESS}`)
      .set('Host', HOST)
      .set('Cookie', cookie);
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('RPC_NOT_CONFIGURED');
  });

  it('returns empty candidate and transaction lists with pagination meta', async () => {
    const { app } = buildTestApp();
    const cookie = await login(app);
    for (const path of ['/api/candidates', '/api/transactions?limit=10']) {
      const res = await request(app).get(path).set('Host', HOST).set('Cookie', cookie);
      expect(res.body.data).toEqual([]);
      expect(res.body.meta.total).toBe(0);
    }
  });

  it('exposes integration status as booleans only', async () => {
    const { app } = buildTestApp();
    const cookie = await login(app);
    const res = await request(app).get('/api/integrations').set('Host', HOST).set('Cookie', cookie);
    expect(res.body.data).toEqual({
      rpc: { configured: false, chainId: null },
      montra: { configured: false, factoryAddress: null },
      x: { configured: false, providers: [] },
    });
    expect(JSON.stringify(res.body)).not.toMatch(/secret|token|password/i);
  });

  it('returns agent status and 404 for unknown routes', async () => {
    const { app } = buildTestApp();
    const cookie = await login(app);
    const status = await request(app)
      .get('/api/agent/status')
      .set('Host', HOST)
      .set('Cookie', cookie);
    expect(status.body.data.state).toBe('offline');
    const missing = await request(app).get('/api/nope').set('Host', HOST).set('Cookie', cookie);
    expect(missing.status).toBe(404);
  });
});

describe('scanner and candidates', () => {
  it('validates and stores scanner filters', async () => {
    const { app } = buildTestApp();
    const cookie = await login(app);
    const put = (body: object) =>
      request(app)
        .put('/api/scanner/filters')
        .set('Host', HOST)
        .set(CSRF)
        .set('Cookie', cookie)
        .send(body);
    const valid = {
      scannerEnabled: true,
      keywords: ['Launch', 'launch', 'presale'],
      excludedKeywords: [],
      monitoredAccounts: ['@NovaProtocol'],
      excludedAccounts: [],
      languages: ['en'],
      minFollowers: 100,
      maxFollowers: 50,
      minAccountAgeDays: null,
      minPosts: null,
      scanIntervalSeconds: 600,
      dedupeEnabled: true,
    };
    const bad = await put(valid);
    expect(bad.status).toBe(400);
    expect(bad.body.error.message).toMatch(/maxFollowers/);

    const saved = await put({ ...valid, maxFollowers: null });
    expect(saved.status).toBe(200);
    expect(saved.body.data.keywords).toEqual(['launch', 'presale']);
    expect(saved.body.data.monitoredAccounts).toEqual(['novaprotocol']);
    expect((await put({ ...valid, maxFollowers: null, scanIntervalSeconds: 10 })).status).toBe(400);
  });

  it('reports scanner status and queues manual scans', async () => {
    const { app } = buildTestApp();
    const cookie = await login(app);
    const status = await request(app)
      .get('/api/scanner/status')
      .set('Host', HOST)
      .set('Cookie', cookie);
    expect(status.body.data).toMatchObject({ state: 'offline', totalCandidates: 0, providers: [] });
    const run = await request(app)
      .post('/api/scanner/run')
      .set('Host', HOST)
      .set(CSRF)
      .set('Cookie', cookie);
    expect(run.status).toBe(202);
    const sessions = await request(app)
      .get('/api/scanner/sessions')
      .set('Host', HOST)
      .set('Cookie', cookie);
    expect(sessions.body.data).toEqual([]);
  });

  it('returns 503 when the scan queue is unavailable', async () => {
    const { ScannerUnavailableError } = await import('../apps/api/src/services/scanner.js');
    const { app } = buildTestApp({
      scanner: {
        status: async () => {
          throw new Error('unused');
        },
        trigger: async () => {
          throw new ScannerUnavailableError('down');
        },
        analyzeCandidate: async () => {
          throw new ScannerUnavailableError('down');
        },
      },
    });
    const cookie = await login(app);
    const run = await request(app)
      .post('/api/scanner/run')
      .set('Host', HOST)
      .set(CSRF)
      .set('Cookie', cookie);
    expect(run.status).toBe(503);
  });

  it('lists, filters, shows and reviews candidates', async () => {
    const { app, deps } = buildTestApp();
    const cookie = await login(app);
    const repos = deps.repos;
    await repos.x.upsertSource({
      name: 'x-api-v2',
      kind: 'official',
      status: 'up',
      lastError: null,
      lastCheckedAt: null,
      rateLimitResetAt: null,
      requestsOk: 1,
      requestsFailed: 0,
    });
    const { account } = await repos.x.upsertAccount(
      {
        xUserId: '1',
        username: 'novaprotocol',
        displayName: 'Nova',
        description: '',
        followers: 10,
        following: 1,
        postCount: 5,
        accountCreatedAt: null,
        verified: false,
        profileUrl: 'https://x.com/novaprotocol',
      },
      'x-api-v2',
    );
    const { post } = await repos.x.insertPost(
      {
        xPostId: '9',
        authorXUserId: '1',
        text: '$NOVA launch',
        lang: 'en',
        postedAt: new Date().toISOString(),
        metrics: null,
        url: 'https://x.com/novaprotocol/status/9',
      },
      { accountId: account.id, sourceName: 'x-api-v2', scanSessionId: null, contentHash: 'h' },
    );
    const { id } = await repos.candidates.upsert({
      postId: post.id,
      accountId: account.id,
      sourceName: 'x-api-v2',
      scanSessionId: null,
      analysis: {
        analyzerVersion: 'rules-1',
        score: 70,
        riskLevel: 'low',
        recommendation: 'review',
        dimensions: {
          authenticity: 1,
          accountHistory: 1,
          postingConsistency: 1,
          projectMetadata: 1,
          launchAnnouncement: 1,
          scamRisk: 0,
          duplicateRisk: 0,
        },
        indicators: [],
        projectName: 'NOVA',
        tokenAddress: null,
        actionable: false,
      },
    });
    const get = (path: string) => request(app).get(path).set('Host', HOST).set('Cookie', cookie);

    expect((await get('/api/candidates?q=nova')).body.meta.total).toBe(1);
    expect((await get('/api/candidates?risk=critical')).body.meta.total).toBe(0);
    expect((await get('/api/candidates?minScore=500')).status).toBe(400);

    const detail = await get(`/api/candidates/${id}`);
    expect(detail.body.data.source).toMatchObject({
      provider: 'x-api-v2',
      providerKind: 'official',
    });
    expect((await get('/api/candidates/missing')).status).toBe(404);

    const review = await request(app)
      .post(`/api/candidates/${id}/reviews`)
      .set('Host', HOST)
      .set(CSRF)
      .set('Cookie', cookie)
      .send({ decision: 'rejected', note: 'meniru akun lain' });
    expect(review.status).toBe(201);
    expect((await get(`/api/candidates/${id}`)).body.data).toMatchObject({
      status: 'rejected',
      reviews: [{ note: 'meniru akun lain' }],
    });
    const badReview = await request(app)
      .post(`/api/candidates/${id}/reviews`)
      .set('Host', HOST)
      .set(CSRF)
      .set('Cookie', cookie)
      .send({ decision: 'buy' });
    expect(badReview.status).toBe(400);
  });
});
