import type { Server as HttpServer } from 'node:http';
import type { Redis } from 'ioredis';
import { Server } from 'socket.io';
import { isLoopbackHost } from '@agen-007/config';
import { EVENTS, REDIS_KEYS, type AgentStatus, type Logger } from '@agen-007/shared';
import type { SessionManager } from './auth.js';
import { hostnameOf, readSessionToken } from './middleware/security.js';

const STATUS_PUSH_INTERVAL_MS = 5000;

interface RealtimeDeps {
  httpServer: HttpServer;
  sessions: SessionManager;
  allowedOrigins: string[];
  subscriber: Redis;
  agentStatus(): Promise<AgentStatus>;
  logger: Logger;
}

/** Socket.IO bridge: authenticated dashboard clients receive worker events relayed from Redis. */
export function attachRealtime(deps: RealtimeDeps): { close(): Promise<void> } {
  const io = new Server(deps.httpServer, {
    serveClient: false,
    allowRequest: (req, callback) => {
      const hostname = hostnameOf(req.headers.host);
      const origin = req.headers.origin;
      const allowed =
        hostname !== null &&
        isLoopbackHost(hostname) &&
        (!origin || deps.allowedOrigins.includes(origin)) &&
        deps.sessions.verify(readSessionToken(req.headers.cookie)) !== null;
      callback(null, allowed);
    },
  });

  const pushStatus = async () => {
    if (io.engine.clientsCount === 0) return;
    try {
      io.emit(EVENTS.agentStatus, await deps.agentStatus());
    } catch (error) {
      deps.logger.warn({ err: error }, 'status push failed');
    }
  };
  const timer = setInterval(() => void pushStatus(), STATUS_PUSH_INTERVAL_MS);
  io.on('connection', () => void pushStatus());

  deps.subscriber.on('message', (channel, message) => {
    if (channel !== REDIS_KEYS.events) return;
    try {
      const event = JSON.parse(message) as { type: string; payload: unknown };
      io.emit(event.type, event.payload);
    } catch (error) {
      deps.logger.warn({ err: error }, 'invalid event on redis channel');
    }
  });
  deps.subscriber.subscribe(REDIS_KEYS.events).catch((error: unknown) => {
    deps.logger.warn(
      { err: error },
      'redis subscribe failed; live events disabled until reconnect',
    );
  });

  return {
    close: () =>
      new Promise((resolve) => {
        clearInterval(timer);
        // io.close() also closes the shared http server; main.ts awaits that separately.
        io.disconnectSockets(true);
        io.removeAllListeners();
        resolve();
      }),
  };
}
