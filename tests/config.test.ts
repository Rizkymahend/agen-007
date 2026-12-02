import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '@agen-007/config';
import { baseEnv } from './helpers.js';

describe('loadConfig', () => {
  it('defaults API and web hosts to 127.0.0.1', () => {
    const config = loadConfig(baseEnv());
    expect(config.api).toEqual({ host: '127.0.0.1', port: 3001 });
    expect(config.web.host).toBe('127.0.0.1');
  });

  it('rejects a non-loopback API host', () => {
    expect(() => loadConfig(baseEnv({ API_HOST: '0.0.0.0' }))).toThrow(ConfigError);
  });

  it('rejects a short session secret', () => {
    expect(() => loadConfig(baseEnv({ SESSION_SECRET: 'short' }))).toThrow(/SESSION_SECRET/);
  });

  it('rejects a malformed password hash', () => {
    expect(() => loadConfig(baseEnv({ DASHBOARD_PASSWORD_HASH: 'plaintext' }))).toThrow(
      /DASHBOARD_PASSWORD_HASH/,
    );
  });

  it('treats empty optional values as not configured', () => {
    const config = loadConfig(baseEnv({ RPC_URL: '', CHAIN_ID: '', X_BEARER_TOKEN: '  ' }));
    expect(config.chain).toEqual({ rpcUrl: null, chainId: null });
    expect(config.x.bearerToken).toBeNull();
  });

  it('rejects an invalid chain id and Montra address', () => {
    expect(() => loadConfig(baseEnv({ CHAIN_ID: 'abc' }))).toThrow(/CHAIN_ID/);
    expect(() => loadConfig(baseEnv({ MONTRA_FACTORY_ADDRESS: '0x123' }))).toThrow(/MONTRA/);
  });

  it('returns a frozen object', () => {
    expect(Object.isFrozen(loadConfig(baseEnv()))).toBe(true);
  });
});
