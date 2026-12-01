import type { AppConfig } from '@agen-007/config';
import type { ChainClient } from '@agen-007/blockchain';
import type { Repositories } from '@agen-007/database';
import type { AgentStatus, Logger, ServiceState } from '@agen-007/shared';
import type { SessionManager } from './auth.js';
import type { ScannerService } from './services/scanner.js';

export interface HealthProbes {
  database(): Promise<boolean>;
  redis(): Promise<boolean>;
  rpc(): Promise<ServiceState>;
}

/** Everything the HTTP layer needs, injected so tests can supply fakes. */
export interface AppDeps {
  config: Readonly<AppConfig>;
  logger: Logger;
  repos: Repositories;
  sessions: SessionManager;
  probes: HealthProbes;
  agentStatus(): Promise<AgentStatus>;
  chain: ChainClient | null;
  scanner: ScannerService;
  startedAt: number;
}
