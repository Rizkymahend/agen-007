import { describe, expect, it } from 'vitest';
import {
  Ledger,
  LedgerConflictError,
  LedgerValidationError,
  formatUsd,
  usd,
  valueOf,
  type LedgerEvent,
} from '@agen-007/accounting';

const at = '2026-12-02T00:00:00.000Z';
const zeroMarks = {};

describe('fixed-point money', () => {
  it('parses and formats USD without floating point', () => {
    expect(usd('0.1') + usd('0.2')).toBe(usd('0.3')); // would fail with floats
    expect(formatUsd(usd('1234.5678'), 2)).toBe('1234.56');
    expect(formatUsd(usd('-0.5'))).toBe('-0.50');
    expect(() => usd('1e5')).toThrow();
    expect(() => usd('0.' + '1'.repeat(19))).toThrow(/Presisi/);
  });

  it('values raw token amounts with their decimals', () => {
    // 1.5 tokens (18 decimals) at $2.00 = $3.00
    expect(valueOf(1_500_000_000_000_000_000n, 18, usd('2'))).toBe(usd('3'));
    // uint256-sized quantities stay exact
    expect(valueOf(2n ** 200n, 18, usd('1')) > 0n).toBe(true);
  });
});

describe('capital is not profit', () => {
  it('deposits are not profit and withdrawals are not losses', () => {
    const ledger = new Ledger();
    ledger.record({ kind: 'deposit', ref: 'd1', at, usd: usd('100') });
    ledger.record({ kind: 'withdrawal', ref: 'w1', at, usd: usd('40') });
    const s = ledger.summary(usd('60'), zeroMarks);
    expect(s.netPnl).toBe(0n);
    expect(s.netOperatingResult).toBe(0n);
    expect(s.realizedPnl).toBe(0n);
  });

  it('internal allocations and returns are neither revenue nor expense (only their gas is)', () => {
    const ledger = new Ledger();
    ledger.record({ kind: 'deposit', ref: 'd1', at, usd: usd('100') });
    ledger.record({
      kind: 'internal_transfer',
      purpose: 'allocation',
      ref: 'a1',
      at,
      usd: usd('90'),
      gasUsd: usd('0.01'),
    });
    ledger.record({
      kind: 'internal_transfer',
      purpose: 'return',
      ref: 'r1',
      at,
      usd: usd('89.98'),
      gasUsd: usd('0.01'),
    });
    const s = ledger.summary(usd('99.98'), zeroMarks);
    expect(s.allocated).toBe(usd('90'));
    expect(s.returned).toBe(usd('89.98'));
    expect(s.feeIncome.total).toBe(0n);
    expect(s.operatingExpenses).toBe(usd('0.02'));
    expect(s.netPnl).toBe(usd('-0.02'));
    expect(s.netOperatingResult).toBe(usd('-0.02'));
  });
});

describe('trading PnL (FIFO, costs counted exactly once)', () => {
  it('realizes profit after entry and exit costs', () => {
    const ledger = new Ledger();
    ledger.record({
      kind: 'trade',
      side: 'buy',
      ref: 'b1',
      at,
      positionKey: 'TKN',
      tokenAmountRaw: 1000n,
      quoteUsd: usd('90'),
      gasUsd: usd('0.02'),
      feesUsd: usd('0.5'),
    });
    ledger.record({
      kind: 'trade',
      side: 'sell',
      ref: 's1',
      at,
      positionKey: 'TKN',
      tokenAmountRaw: 1000n,
      quoteUsd: usd('120'),
      gasUsd: usd('0.02'),
      feesUsd: usd('0.6'),
    });
    const [trade] = ledger.realizedTrades();
    expect(trade).toMatchObject({
      costBasisUsd: usd('90.52'),
      exitCostsUsd: usd('0.62'),
      pnlUsd: usd('28.86'),
    });
    const s = ledger.summary(0n, zeroMarks);
    expect(s.realizedGains).toBe(usd('28.86'));
    expect(s.realizedLosses).toBe(0n);
    expect(s.tradingCosts).toEqual({ entry: usd('0.52'), exit: usd('0.62') });
    expect(s.operatingExpenses).toBe(0n); // trading costs are not counted again here
  });

  it('realizes a loss and keeps realized and unrealized separate', () => {
    const ledger = new Ledger();
    ledger.record({
      kind: 'trade',
      side: 'buy',
      ref: 'b1',
      at,
      positionKey: 'TKN',
      tokenAmountRaw: 100n,
      quoteUsd: usd('50'),
      gasUsd: 0n,
      feesUsd: 0n,
    });
    ledger.record({
      kind: 'trade',
      side: 'buy',
      ref: 'b2',
      at,
      positionKey: 'TKN',
      tokenAmountRaw: 100n,
      quoteUsd: usd('70'),
      gasUsd: 0n,
      feesUsd: 0n,
    });
    // FIFO: selling 150 consumes lot1 (50) + half of lot2 (35) = 85 basis
    ledger.record({
      kind: 'trade',
      side: 'sell',
      ref: 's1',
      at,
      positionKey: 'TKN',
      tokenAmountRaw: 150n,
      quoteUsd: usd('60'),
      gasUsd: usd('1'),
      feesUsd: 0n,
    });
    expect(ledger.realizedTrades()[0]!.pnlUsd).toBe(usd('-26'));
    expect(ledger.openQuantity('TKN')).toBe(50n);
    expect(ledger.openCostBasis('TKN')).toBe(usd('35'));

    const s = ledger.summary(0n, { TKN: { valueUsd: usd('40'), estimatedExitCostUsd: usd('1') } });
    expect(s.realizedLosses).toBe(usd('26'));
    expect(s.realizedPnl).toBe(usd('-26'));
    expect(s.unrealizedPnl).toBe(usd('4')); // 40 - 35 - 1
    expect(s.openPositionsValue).toBe(usd('40'));
  });

  it('never sells more than is open and requires a current mark for open positions', () => {
    const ledger = new Ledger();
    ledger.record({
      kind: 'trade',
      side: 'buy',
      ref: 'b1',
      at,
      positionKey: 'TKN',
      tokenAmountRaw: 10n,
      quoteUsd: usd('1'),
      gasUsd: 0n,
      feesUsd: 0n,
    });
    expect(() =>
      ledger.record({
        kind: 'trade',
        side: 'sell',
        ref: 's1',
        at,
        positionKey: 'TKN',
        tokenAmountRaw: 11n,
        quoteUsd: usd('2'),
        gasUsd: 0n,
        feesUsd: 0n,
      }),
    ).toThrow(LedgerValidationError);
    expect(() => ledger.summary(0n, {})).toThrow(/harga terkini/);
  });
});

describe('double-count prevention', () => {
  it('counts a re-recorded fee event once and rejects a conflicting copy', () => {
    const ledger = new Ledger();
    const fee: LedgerEvent = {
      kind: 'fee_income',
      source: 'creator_fee',
      ref: '99901:0xabc:3',
      at,
      usd: usd('3'),
    };
    expect(ledger.record(fee)).toBe(true);
    expect(ledger.record({ ...fee })).toBe(false);
    expect(ledger.summary(usd('3'), zeroMarks).feeIncome).toMatchObject({
      creator_fee: usd('3'),
      total: usd('3'),
    });
    expect(() => ledger.record({ ...fee, usd: usd('30') })).toThrow(LedgerConflictError);
  });

  it('rejects negative amounts and invalid timestamps', () => {
    const ledger = new Ledger();
    expect(() =>
      ledger.record({ kind: 'expense', category: 'other', ref: 'e1', at, usd: -1n }),
    ).toThrow(LedgerValidationError);
    expect(() => ledger.record({ kind: 'deposit', ref: 'd1', at: 'yesterday', usd: 1n })).toThrow(
      LedgerValidationError,
    );
  });
});

describe('full session reconciliation', () => {
  it('net PnL from balances equals the operating result from the ledger (constant prices)', () => {
    const ledger = new Ledger();
    const events: LedgerEvent[] = [
      { kind: 'deposit', ref: 'dep', at, usd: usd('100') },
      {
        kind: 'internal_transfer',
        purpose: 'allocation',
        ref: 'alloc',
        at,
        usd: usd('95'),
        gasUsd: usd('0.01'),
      },
      {
        kind: 'trade',
        side: 'buy',
        ref: 'buy',
        at,
        positionKey: 'TKN',
        tokenAmountRaw: 1000n,
        quoteUsd: usd('90'),
        gasUsd: usd('0.02'),
        feesUsd: usd('0.5'),
      },
      { kind: 'fee_income', source: 'creator_fee', ref: 'fee', at, usd: usd('3') },
      {
        kind: 'trade',
        side: 'sell',
        ref: 'sell',
        at,
        positionKey: 'TKN',
        tokenAmountRaw: 1000n,
        quoteUsd: usd('120'),
        gasUsd: usd('0.02'),
        feesUsd: usd('0.6'),
      },
      {
        kind: 'internal_transfer',
        purpose: 'return',
        ref: 'ret',
        at,
        usd: usd('127.85'),
        gasUsd: usd('0.01'),
      },
      { kind: 'expense', category: 'external_service', ref: 'api', at, usd: usd('1') },
    ];
    events.forEach((e) => ledger.record(e));
    // Wallet balances computed independently from cash flows:
    // 100 - 0.01 - 90 - 0.02 - 0.5 + 3 + 120 - 0.02 - 0.6 - 0.01 - 1 = 130.84
    const s = ledger.summary(usd('130.84'), zeroMarks);
    expect(s.netPnl).toBe(usd('30.84'));
    expect(s.realizedPnl).toBe(usd('28.86'));
    expect(s.feeIncome.total).toBe(usd('3'));
    expect(s.operatingExpenses).toBe(usd('1.02'));
    expect(s.netOperatingResult).toBe(s.netPnl); // reconciled: nothing missing or double counted
    expect(s.unrealizedPnl).toBe(0n);
  });
});
