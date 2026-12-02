import { describe, expect, it } from 'vitest';
import { usd } from '@agen-007/accounting';
import { TelegramNotifier, renderNotification, scrubSecrets } from '@agen-007/notify';
import { checkBoundedAuto, evaluateExit, type ExitInput } from '@agen-007/risk';

const T0 = Date.parse('2026-12-02T00:00:00.000Z');
const base: ExitInput = {
  mode: 'bounded_auto',
  emergencyStop: false,
  ownLaunch: false,
  acquiredAt: new Date(T0).toISOString(),
  now: T0 + 5_000,
  costBasisUsd: usd('100'),
  quote: { expectedOutUsd: usd('101'), priceImpactBps: 50, liquidityUsd: usd('50000') },
  estimatedGasUsd: usd('0.05'),
  tokenBalanceRaw: 1000n,
  policy: {
    holdSeconds: 30,
    takeProfitBps: 2000,
    stopLossBps: 1000,
    maxSlippageBps: 300,
    minLiquidityUsd: usd('10000'),
    maxGasUsd: usd('1'),
  },
};

describe('exit evaluation', () => {
  it('holds until the timer expires, then evaluates instead of selling blindly', () => {
    expect(evaluateExit(base)).toMatchObject({ action: 'hold', trigger: null });
    const expired = evaluateExit({ ...base, now: T0 + 30_000 });
    expect(expired).toMatchObject({ action: 'execute', trigger: 'timer' });
    expect(expired.expectedPnlUsd).toBe(usd('0.95'));
  });

  it('triggers take-profit and stop-loss before the timer', () => {
    const up = { ...base, quote: { ...base.quote!, expectedOutUsd: usd('130') } };
    expect(evaluateExit(up).trigger).toBe('take_profit');
    const down = { ...base, quote: { ...base.quote!, expectedOutUsd: usd('85') } };
    expect(evaluateExit(down).trigger).toBe('stop_loss');
  });

  it('pauses with reasons when market checks fail at exit time', () => {
    const bad = evaluateExit({
      ...base,
      now: T0 + 60_000,
      estimatedGasUsd: usd('5'),
      quote: { expectedOutUsd: usd('101'), priceImpactBps: 900, liquidityUsd: usd('100') },
    });
    expect(bad.action).toBe('pause');
    expect(bad.reasons).toEqual([
      'Likuiditas pool di bawah minimum',
      'Price impact melebihi slippage maksimum',
      'Gas melebihi batas',
    ]);
  });

  it('honours emergency stop, missing quotes and empty balances', () => {
    expect(evaluateExit({ ...base, emergencyStop: true }).action).toBe('pause');
    expect(evaluateExit({ ...base, quote: null }).action).toBe('pause');
    expect(evaluateExit({ ...base, tokenBalanceRaw: 0n }).action).toBe('pause');
  });

  it('maps modes: monitor/dry-run simulate, approval asks, own launches always ask', () => {
    const due = { ...base, now: T0 + 30_000 };
    expect(evaluateExit({ ...due, mode: 'monitor' }).action).toBe('simulate');
    expect(evaluateExit({ ...due, mode: 'dry_run' }).action).toBe('simulate');
    expect(evaluateExit({ ...due, mode: 'approval' }).action).toBe('request_approval');
    expect(evaluateExit({ ...due, ownLaunch: true }).action).toBe('request_approval');
  });
});

describe('bounded automation limits', () => {
  const limits = {
    maxPerTradeUsd: usd('100'),
    maxDailySpendUsd: usd('300'),
    maxDailyLossUsd: usd('50'),
    maxConcurrentSessions: 1,
  };
  const state = { spentTodayUsd: usd('250'), realizedLossTodayUsd: 0n, openSessions: 0 };

  it('allows spends inside every limit and rejects each breached limit', () => {
    expect(checkBoundedAuto(usd('40'), limits, state)).toEqual({ allowed: true, reasons: [] });
    const r = checkBoundedAuto(usd('120'), limits, {
      spentTodayUsd: usd('250'),
      realizedLossTodayUsd: usd('50'),
      openSessions: 1,
    });
    expect(r.allowed).toBe(false);
    expect(r.reasons).toHaveLength(4);
  });
});

describe('Telegram notifications', () => {
  it('scrubs secrets and escapes HTML', () => {
    const key = `0x${'ab'.repeat(32)}`;
    const text = scrubSecrets(
      `key ${key} anthropic sk-ant-api03-abcdefghijk bot 123456789:${'A'.repeat(35)}`,
    );
    expect(text).not.toContain(key);
    expect(text).not.toContain('sk-ant-api03');
    expect(text.match(/\[disensor\]/g)).toHaveLength(3);
    expect(renderNotification({ kind: 'candidate_new', title: '<NOVA>', lines: ['a & b'] })).toBe(
      '<b>Kandidat baru: &lt;NOVA&gt;</b>\na &amp; b',
    );
  });

  it('sends via the Bot API, retries once after 429 and never throws', async () => {
    const calls: Array<{ url: string; body: string }> = [];
    let first = true;
    const fetchFn = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: String(init.body) });
      if (first) {
        first = false;
        return new Response(JSON.stringify({ parameters: { retry_after: 1 } }), { status: 429 });
      }
      return new Response('{"ok":true}', { status: 200 });
    }) as unknown as typeof fetch;
    const notifier = new TelegramNotifier(
      { botToken: 'TOKEN', chatId: '42' },
      fetchFn,
      async () => undefined,
    );
    expect(
      await notifier.send({
        kind: 'emergency_stop',
        title: 'semua eksekusi dihentikan',
        lines: [],
      }),
    ).toBe(true);
    expect(calls).toHaveLength(2);
    expect(calls[0]!.url).toBe('https://api.telegram.org/botTOKEN/sendMessage');
    expect(JSON.parse(calls[1]!.body)).toMatchObject({ chat_id: '42', parse_mode: 'HTML' });

    const broken = new TelegramNotifier(
      { botToken: 'T', chatId: '1' },
      (async () => {
        throw new Error('offline');
      }) as unknown as typeof fetch,
      async () => undefined,
    );
    expect(await broken.send({ kind: 'scan_failed', title: 'x', lines: [] })).toBe(false);
  });
});
