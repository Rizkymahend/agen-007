import type { Redis } from 'ioredis';
import { describe, expect, it } from 'vitest';
import { createMemoryRepositories } from '@agen-007/database';
import { REDIS_KEYS } from '@agen-007/shared';
import { createAgentStatusReader } from '../apps/api/src/services/agent-status.js';

function fakeRedis(status: string, heartbeat: string | null): Redis {
  return {
    status,
    get: async (key: string) => (key === REDIS_KEYS.heartbeat ? heartbeat : null),
  } as unknown as Redis;
}

const beat = (msAgo: number) =>
  JSON.stringify({ at: new Date(Date.now() - msAgo).toISOString(), version: '0.1.0' });

describe('agent status reader', () => {
  it('is unknown when Redis is not connected', async () => {
    const read = createAgentStatusReader(
      fakeRedis('reconnecting', null),
      createMemoryRepositories(),
    );
    expect((await read()).state).toBe('unknown');
  });

  it('is offline without a heartbeat or with a stale one', async () => {
    const repos = createMemoryRepositories();
    expect((await createAgentStatusReader(fakeRedis('ready', null), repos)()).state).toBe(
      'offline',
    );
    expect((await createAgentStatusReader(fakeRedis('ready', beat(60_000)), repos)()).state).toBe(
      'offline',
    );
  });

  it('is paused or running depending on the enabled setting', async () => {
    const repos = createMemoryRepositories();
    const read = createAgentStatusReader(fakeRedis('ready', beat(1000)), repos);
    expect(await read()).toMatchObject({ state: 'paused', workerVersion: '0.1.0' });

    await repos.settings.update({
      agentEnabled: true,
      pollIntervalSeconds: 30,
      maxGasGwei: null,
      notes: '',
    });
    expect((await read()).state).toBe('running');
  });
});
