// Read-only download of official docs from montraxyz.com only. GET requests, no credentials.
import { writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
const B = 'https://montraxyz.com';
mkdirSync('pages', { recursive: true });
mkdirSync('abis', { recursive: true });
const log = [];
async function get(path) {
  const r = { url: B + path, at: new Date().toISOString() };
  try {
    const x = await fetch(r.url, { signal: AbortSignal.timeout(60000) });
    const body = await x.text();
    Object.assign(r, {
      status: x.status,
      type: x.headers.get('content-type'),
      finalUrl: x.url,
      bytes: Buffer.byteLength(body),
      sha256: createHash('sha256').update(body).digest('hex'),
    });
    log.push(r);
    return { ...r, body };
  } catch (e) {
    r.error = String(e.cause ?? e);
    log.push(r);
    return r;
  }
}
const required = ['docs', 'rpc', 'build', 'contracts', 'launching', 'trading', 'events', 'fees'];
const extra = ['reference', 'api', 'anti-snipe', 'elysium', 'protocol', 'keepers'];
for (const n of [...required, ...extra]) {
  // "docs" index: try both markdown names; keep the first that really is markdown.
  const cands =
    n === 'docs' ? ['/docs.md', '/docs/index.md', '/docs/overview.md'] : [`/docs/${n}.md`];
  let ok = null;
  for (const c of cands) {
    const r = await get(c);
    if (r.status === 200 && !/^\s*<(!doctype|html)/i.test(r.body)) {
      ok = r;
      break;
    }
  }
  if (!ok) {
    console.log('NO MARKDOWN', n, cands.join());
    continue;
  }
  const head = `<!-- Page: ${B}/docs${n === 'docs' ? '' : '/' + n}\n     Fetched from: ${ok.url}\n     Fetched at: ${ok.at}\n     sha256 of body: ${ok.sha256} -->\n\n`;
  writeFileSync(`pages/${n}.md`, head + ok.body);
}
for (const f of ['llms.txt', 'llms-full.txt']) {
  const r = await get('/' + f);
  if (r.status === 200)
    writeFileSync(`pages/${f}`, `# URL: ${r.url}\n# Fetched at: ${r.at}\n\n` + r.body);
}
const abis = [
  'LaunchpadRegistry',
  'LaunchFactory',
  'LaunchToken',
  'LaunchHook',
  'LaunchLens',
  'LaunchRouter',
  'QuoteRegistry',
  'FeeSplitter',
  'ProtocolFeeVault',
  'FeeMarket',
  'RouteFiller',
  'BuybackFiller',
  'TokenBurner',
  'PoolManager',
];
for (const [path, out] of [
  ['/docs/abis.json', 'abis/_index.json'],
  ['/docs/abis/events.json', 'abis/_events.json'],
  ...abis.map((a) => [`/docs/abis/${a}.json`, `abis/${a}.json`]),
]) {
  const r = await get(path);
  if (r.status !== 200) {
    console.log('FAIL', path, r.status ?? r.error);
    continue;
  }
  try {
    JSON.parse(r.body);
    writeFileSync(out, r.body);
  } catch {
    console.log('NOT JSON', path);
  }
}
writeFileSync('fetch-log.json', JSON.stringify(log, null, 1));
for (const r of log) console.log(r.status ?? r.error, r.bytes, r.url.replace(B, ''), r.type);
