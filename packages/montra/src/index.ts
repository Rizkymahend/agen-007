import { normalizeAddress } from '@agen-007/blockchain';

/**
 * Montra launchpad integration. Phase 1 only validates configuration;
 * fee-claim and token reads arrive once the contract ABIs are confirmed.
 */
export interface MontraConfig {
  factoryAddress: string | null;
}

export interface MontraStatus {
  configured: boolean;
  factoryAddress: string | null;
}

export function getMontraStatus(config: MontraConfig): MontraStatus {
  if (!config.factoryAddress) return { configured: false, factoryAddress: null };
  return { configured: true, factoryAddress: normalizeAddress(config.factoryAddress) };
}
