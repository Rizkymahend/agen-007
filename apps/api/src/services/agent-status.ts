import type { Redis } from 'ioredis';
import type { Repositories } from '@agen-007/database';
import { REDIS_KEYS, type AgentStatus } from '@agen-007/shared';

/** A heartbeat older than this means the worker is considered offline. */
export const HEARTBEAT_STALE_MS = 30_000;

interface Heartbeat {
  at: string;
  version: string;
}

export function createAgentStatusReader(redis: Redis, repos: Repositories) {
  return async (): Promise<AgentStatus> => {
    const settings = await repos.settings.get().catch(() => null);
    const enabled = settings?.agentEnabled ?? false;
    if (redis.status !== 'ready') {
      return { state: 'unknown', enabled, lastHeartbeatAt: null, workerVersion: null };
    }
    const raw = await redis.get(REDIS_KEYS.heartbeat);
    if (!raw) return { state: 'offline', enabled, lastHeartbeatAt: null, workerVersion: null };

    const beat = JSON.parse(raw) as Heartbeat;
    const fresh = Date.now() - Date.parse(beat.at) < HEARTBEAT_STALE_MS;
    const state = !fresh ? 'offline' : enabled ? 'running' : 'paused';
    return { state, enabled, lastHeartbeatAt: beat.at, workerVersion: beat.version };
  };
}
