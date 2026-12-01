import { OfficialXProvider } from './official.js';
import type { FetchFn, XProvider } from './provider.js';
import { ThirdPartyXProvider } from './third-party.js';

export * from './dedupe.js';
export * from './normalize.js';
export * from './official.js';
export * from './provider.js';
export * from './registry.js';
export * from './third-party.js';

export interface XProviderConfig {
  bearerToken: string | null;
  apiBaseUrl: string;
  thirdParty: { name: string; baseUrl: string | null; apiKey: string | null };
}

/**
 * Builds providers from server-side configuration only. Official X API comes first
 * (preferred); the third-party provider is a fallback. Missing credentials = not registered.
 */
export function createProviders(config: XProviderConfig, fetchFn: FetchFn = fetch): XProvider[] {
  const providers: XProvider[] = [];
  if (config.bearerToken) {
    providers.push(new OfficialXProvider(config.bearerToken, config.apiBaseUrl, fetchFn));
  }
  const { name, baseUrl, apiKey } = config.thirdParty;
  if (baseUrl && apiKey) providers.push(new ThirdPartyXProvider(name, baseUrl, apiKey, fetchFn));
  return providers;
}

export interface XConnectorStatus {
  configured: boolean;
  providers: string[];
}

/** Dashboard-safe status: provider names only, never credentials. */
export function getXConnectorStatus(config: XProviderConfig): XConnectorStatus {
  const providers = createProviders(config).map((p) => p.name);
  return { configured: providers.length > 0, providers };
}
