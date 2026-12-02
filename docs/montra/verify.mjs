// Read-only JSON-RPC checks for Montra on Elysium. No libraries, no keys, no transactions.
// Only the methods in READ_ONLY can be sent.
import { writeFileSync } from 'node:fs';
const RPC = 'https://rpc.montraxyz.com';
const REGISTRY = '0xF1E2FA75422F889e565F3142bdbf60B28dce2aa7'; // /docs/build and /docs/contracts
const READ_ONLY = new Set([
  'eth_chainId',
  'eth_blockNumber',
  'eth_getCode',
  'eth_call',
  'eth_getStorageAt',
  'web3_clientVersion',
]);
// Registry keys named in /docs/build
const KEYS = [
  'factory',
  'router',
  'lens',
  'quoteRegistry',
  'protocolVault',
  'feeMarket',
  'routeFiller',
  'buybackFiller',
  'poolManager',
  'custodian',
  'universalRouter',
  'permit2',
  'quoter',
  'gatewayRouter',
];

// keccak-256 (Ethereum padding), checked against a known vector below
const M = (1n << 64n) - 1n,
  rol = (x, n) => (n ? ((x << BigInt(n)) | (x >> BigInt(64 - n))) & M : x);
const RC = [];
{
  let r = 1;
  for (let i = 0; i < 24; i++) {
    let c = 0n;
    for (let j = 0; j < 7; j++) {
      if (r & 1) c ^= 1n << BigInt((1 << j) - 1);
      r = (r << 1) ^ ((r >> 7) * 0x171);
    }
    RC.push(c);
  }
}
function keccak(buf) {
  const rate = 136,
    p = Buffer.alloc((Math.floor(buf.length / rate) + 1) * rate);
  buf.copy(p);
  p[buf.length] ^= 1;
  p[p.length - 1] ^= 0x80;
  const s = Array(25).fill(0n);
  for (let o = 0; o < p.length; o += rate) {
    for (let i = 0; i < 17; i++) s[i] ^= p.readBigUInt64LE(o + i * 8);
    for (const rc of RC) {
      const c = [0, 1, 2, 3, 4].map((x) => s[x] ^ s[x + 5] ^ s[x + 10] ^ s[x + 15] ^ s[x + 20]);
      for (let x = 0; x < 5; x++) {
        const d = c[(x + 4) % 5] ^ rol(c[(x + 1) % 5], 1);
        for (let y = 0; y < 25; y += 5) s[x + y] ^= d;
      }
      let x = 1,
        y = 0,
        cur = s[1];
      for (let t = 0; t < 24; t++) {
        [x, y] = [y, (2 * x + 3 * y) % 5];
        const k = x + 5 * y,
          nxt = s[k];
        s[k] = rol(cur, (((t + 1) * (t + 2)) / 2) % 64);
        cur = nxt;
      }
      for (let y2 = 0; y2 < 25; y2 += 5) {
        const row = s.slice(y2, y2 + 5);
        for (let x2 = 0; x2 < 5; x2++)
          s[y2 + x2] = row[x2] ^ (~row[(x2 + 1) % 5] & M & row[(x2 + 2) % 5]);
      }
      s[0] ^= rc;
    }
  }
  const out = Buffer.alloc(32);
  for (let i = 0; i < 4; i++) out.writeBigUInt64LE(s[i], i * 8);
  return out.toString('hex');
}
if (keccak(Buffer.alloc(0)) !== 'c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470')
  throw new Error('keccak self-test failed');

const out = { startedAt: new Date().toISOString(), rpc: RPC, calls: [] };
async function rpc(label, method, params = []) {
  if (!READ_ONLY.has(method)) throw new Error('blocked method ' + method);
  const rec = { label, at: new Date().toISOString(), request: { method, params } };
  try {
    const r = await fetch(RPC, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: AbortSignal.timeout(30000),
    });
    rec.http = r.status;
    const t = await r.text();
    try {
      rec.response = JSON.parse(t);
    } catch {
      rec.body = t.slice(0, 500);
    }
  } catch (e) {
    rec.error = String(e.cause ?? e);
  }
  out.calls.push(rec);
  return rec.response?.result;
}
async function code(label, addr) {
  const c = await rpc('code:' + label, 'eth_getCode', [addr, 'latest']);
  if (typeof c !== 'string') return null;
  const b = Buffer.from(c.slice(2), 'hex');
  return { bytes: b.length, keccak: keccak(b) };
}
const sum = (out.summary = {});
sum.chainId = await rpc('chainId', 'eth_chainId');
sum.block = await rpc('block', 'eth_blockNumber');
sum.client = await rpc('client', 'web3_clientVersion');
sum.registryCode = await code('registry', REGISTRY);
const sel = (sum.getSelector = keccak(Buffer.from('get(bytes32)')).slice(0, 8));
sum.resolved = {};
for (const k of KEYS) {
  const enc = {
    ascii: Buffer.from(k).toString('hex').padEnd(64, '0'),
    keccak: keccak(Buffer.from(k)),
  };
  for (const [how, word] of Object.entries(enc)) {
    const r = await rpc(`get:${k}:${how}`, 'eth_call', [
      { to: REGISTRY, data: '0x' + sel + word },
      'latest',
    ]);
    if (typeof r === 'string' && r.length === 66 && BigInt(r) !== 0n) {
      const address = '0x' + r.slice(26);
      sum.resolved[k] = { keyEncoding: how, address, code: await code(k, address) };
      break;
    }
  }
  sum.resolved[k] ??= null;
}
const hooks = await rpc('hooks', 'eth_call', [
  { to: REGISTRY, data: '0x' + keccak(Buffer.from('hooks()')).slice(0, 8) },
  'latest',
]);
sum.hooksRaw = hooks ?? null;
// Expect ABI address[]: offset 0x20, length, items
if (typeof hooks === 'string' && hooks.length >= 130 && BigInt('0x' + hooks.slice(2, 66)) === 32n) {
  const n = Number(BigInt('0x' + hooks.slice(66, 130)));
  sum.hooks = [];
  for (let i = 0; i < Math.min(n, 50); i++) {
    const address = '0x' + hooks.slice(130 + i * 64 + 24, 130 + (i + 1) * 64);
    sum.hooks.push({
      address,
      low14: '0x' + (parseInt(address.slice(-4), 16) & 0x3fff).toString(16),
      code: await code('hook' + i, address),
    });
  }
}
out.finishedAt = new Date().toISOString();
writeFileSync('onchain.json', JSON.stringify(out, null, 1));
console.log(JSON.stringify(sum, null, 1));
for (const c of out.calls.filter((c) => c.error || c.response?.error || c.http !== 200).slice(0, 8))
  console.log('ERR', c.label, c.http, c.error ?? JSON.stringify(c.response?.error ?? c.body));
