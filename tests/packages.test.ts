import { describe, expect, it } from 'vitest';
import { createChainClient, normalizeAddress, pingRpc } from '@agen-007/blockchain';
import { getMontraStatus } from '@agen-007/montra';
import { evmAddressSchema, fail, ok } from '@agen-007/shared';

describe('shared', () => {
  it('builds response envelopes', () => {
    expect(ok([1], { total: 1, limit: 10, offset: 0 })).toMatchObject({
      success: true,
      error: null,
    });
    expect(fail('E', 'msg')).toEqual({
      success: false,
      data: null,
      error: { code: 'E', message: 'msg' },
    });
  });

  it('validates EVM addresses', () => {
    expect(evmAddressSchema.safeParse('0x52908400098527886e0f7030069857d2e4169ee7').success).toBe(
      true,
    );
    expect(evmAddressSchema.safeParse('52908400098527886e0f7030069857d2e4169ee7').success).toBe(
      false,
    );
  });
});

describe('blockchain', () => {
  it('returns no client when RPC is not configured', async () => {
    const client = createChainClient(null, null);
    expect(client).toBeNull();
    expect(await pingRpc(client)).toBe(false);
  });

  it('checksums addresses and rejects invalid ones', () => {
    expect(normalizeAddress('0x52908400098527886e0f7030069857d2e4169ee7')).toBe(
      '0x52908400098527886E0F7030069857D2E4169EE7',
    );
    expect(() => normalizeAddress('0xnope')).toThrow();
  });
});

describe('connectors', () => {
  it('reports Montra configuration', () => {
    expect(getMontraStatus({ factoryAddress: null })).toEqual({
      configured: false,
      factoryAddress: null,
    });
    expect(
      getMontraStatus({ factoryAddress: '0x52908400098527886e0f7030069857d2e4169ee7' }).configured,
    ).toBe(true);
  });
});
