import { proportion } from './money.js';

interface Base {
  /** Unique, stable reference (e.g. `chainId:txHash:logIndex`). Same ref = same event. */
  ref: string;
  /** ISO timestamp of the on-chain/off-chain event. */
  at: string;
}

/** External capital in/out. Never income, never loss. */
export interface CapitalEvent extends Base {
  kind: 'deposit' | 'withdrawal';
  usd: bigint;
}

/** Movement between the user's own wallets. Only its gas is an expense. */
export interface InternalTransferEvent extends Base {
  kind: 'internal_transfer';
  purpose: 'allocation' | 'return';
  usd: bigint;
  gasUsd: bigint;
}

export interface FeeIncomeEvent extends Base {
  kind: 'fee_income';
  source: 'creator_fee' | 'trading_fee' | 'other';
  usd: bigint;
}

/**
 * A confirmed swap. `quoteUsd` is what was paid (buy) or received (sell) valued at the
 * historical rate of that transaction; it is never revalued later.
 */
export interface TradeEvent extends Base {
  kind: 'trade';
  side: 'buy' | 'sell';
  positionKey: string;
  tokenAmountRaw: bigint;
  quoteUsd: bigint;
  gasUsd: bigint;
  /** Protocol, swap and anti-snipe fees paid on this trade. */
  feesUsd: bigint;
}

export interface ExpenseEvent extends Base {
  kind: 'expense';
  category: 'gas' | 'launch_fee' | 'external_service' | 'other';
  usd: bigint;
}

export type LedgerEvent =
  CapitalEvent | InternalTransferEvent | FeeIncomeEvent | TradeEvent | ExpenseEvent;

export class LedgerConflictError extends Error {
  override name = 'LedgerConflictError';
}
export class LedgerValidationError extends Error {
  override name = 'LedgerValidationError';
}

interface Lot {
  qtyRaw: bigint;
  /** Purchase price + entry costs (gas, fees) still attached to this lot. */
  costUsd: bigint;
}

export interface RealizedTrade {
  ref: string;
  positionKey: string;
  proceedsUsd: bigint;
  costBasisUsd: bigint;
  exitCostsUsd: bigint;
  pnlUsd: bigint;
}

export interface PositionMark {
  /** Current market value of the remaining quantity (from a quote, not the entry price). */
  valueUsd: bigint;
  /** Estimated cost to exit (gas + fees + slippage), subtracted from unrealized PnL. */
  estimatedExitCostUsd: bigint;
}

export interface LedgerSummary {
  deposits: bigint;
  withdrawals: bigint;
  allocated: bigint;
  returned: bigint;
  feeIncome: { creator_fee: bigint; trading_fee: bigint; other: bigint; total: bigint };
  realizedGains: bigint;
  realizedLosses: bigint;
  realizedPnl: bigint;
  tradingCosts: { entry: bigint; exit: bigint };
  operatingExpenses: bigint;
  openCostBasis: bigint;
  openPositionsValue: bigint;
  unrealizedPnl: bigint;
  totalAssets: bigint;
  netPnl: bigint;
  netOperatingResult: bigint;
}

const sameEvent = (a: LedgerEvent, b: LedgerEvent) =>
  JSON.stringify(a, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)) ===
  JSON.stringify(b, (_k, v) => (typeof v === 'bigint' ? v.toString() : v));

/**
 * Double-entry-style accounting over confirmed events. Rules enforced here:
 *  - deposits/withdrawals are capital, never profit or loss;
 *  - internal transfers are neither revenue nor expense (only their gas is an expense);
 *  - entry costs are capitalized into FIFO lots and exit costs reduce proceeds, so every
 *    trading cost is counted exactly once (inside trading PnL, not again as an expense);
 *  - each `ref` is counted once; re-recording it is a no-op, a conflicting copy is an error.
 */
export class Ledger {
  private readonly events = new Map<string, LedgerEvent>();
  private readonly lots = new Map<string, Lot[]>();
  private readonly realized: RealizedTrade[] = [];
  private readonly totals = {
    deposits: 0n,
    withdrawals: 0n,
    allocated: 0n,
    returned: 0n,
    fee: { creator_fee: 0n, trading_fee: 0n, other: 0n },
    entryCosts: 0n,
    exitCosts: 0n,
    operatingExpenses: 0n,
  };

  /** Returns false when the event was already recorded (idempotent). */
  record(event: LedgerEvent): boolean {
    const existing = this.events.get(event.ref);
    if (existing) {
      if (sameEvent(existing, event)) return false;
      throw new LedgerConflictError(`ref ${event.ref} sudah tercatat dengan isi berbeda`);
    }
    this.validate(event);
    this.apply(event);
    this.events.set(event.ref, event);
    return true;
  }

  realizedTrades(): readonly RealizedTrade[] {
    return this.realized;
  }

  openQuantity(positionKey: string): bigint {
    return (this.lots.get(positionKey) ?? []).reduce((sum, lot) => sum + lot.qtyRaw, 0n);
  }

  openCostBasis(positionKey?: string): bigint {
    const keys = positionKey ? [positionKey] : [...this.lots.keys()];
    return keys.reduce(
      (sum, key) => sum + (this.lots.get(key) ?? []).reduce((s, l) => s + l.costUsd, 0n),
      0n,
    );
  }

  /**
   * @param walletBalancesUsd value of all registered wallet balances (excluding open positions)
   * @param marks current marks for every position that still has open quantity
   */
  summary(walletBalancesUsd: bigint, marks: Record<string, PositionMark>): LedgerSummary {
    let openPositionsValue = 0n;
    let unrealizedPnl = 0n;
    for (const [key, lots] of this.lots) {
      const qty = lots.reduce((s, l) => s + l.qtyRaw, 0n);
      if (qty === 0n) continue;
      const mark = marks[key];
      if (!mark) throw new LedgerValidationError(`Tidak ada harga terkini untuk posisi ${key}`);
      openPositionsValue += mark.valueUsd;
      unrealizedPnl += mark.valueUsd - this.openCostBasis(key) - mark.estimatedExitCostUsd;
    }
    const realizedGains = this.realized.reduce((s, r) => (r.pnlUsd > 0n ? s + r.pnlUsd : s), 0n);
    const realizedLosses = this.realized.reduce((s, r) => (r.pnlUsd < 0n ? s - r.pnlUsd : s), 0n);
    const realizedPnl = realizedGains - realizedLosses;
    const fee = this.totals.fee;
    const feeTotal = fee.creator_fee + fee.trading_fee + fee.other;
    const totalAssets = walletBalancesUsd + openPositionsValue;
    return {
      deposits: this.totals.deposits,
      withdrawals: this.totals.withdrawals,
      allocated: this.totals.allocated,
      returned: this.totals.returned,
      feeIncome: { ...fee, total: feeTotal },
      realizedGains,
      realizedLosses,
      realizedPnl,
      tradingCosts: { entry: this.totals.entryCosts, exit: this.totals.exitCosts },
      operatingExpenses: this.totals.operatingExpenses,
      openCostBasis: this.openCostBasis(),
      openPositionsValue,
      unrealizedPnl,
      totalAssets,
      netPnl: totalAssets + this.totals.withdrawals - this.totals.deposits,
      netOperatingResult: realizedPnl + feeTotal - this.totals.operatingExpenses,
    };
  }

  private validate(event: LedgerEvent): void {
    const amounts: bigint[] =
      event.kind === 'trade'
        ? [event.tokenAmountRaw, event.quoteUsd, event.gasUsd, event.feesUsd]
        : event.kind === 'internal_transfer'
          ? [event.usd, event.gasUsd]
          : [event.usd];
    if (amounts.some((a) => a < 0n))
      throw new LedgerValidationError(`Jumlah negatif di ${event.ref}`);
    if (Number.isNaN(Date.parse(event.at)))
      throw new LedgerValidationError(`Waktu tidak valid di ${event.ref}`);
    if (event.kind === 'trade') {
      if (event.tokenAmountRaw === 0n)
        throw new LedgerValidationError(`Jumlah token 0 di ${event.ref}`);
      if (event.side === 'sell' && event.tokenAmountRaw > this.openQuantity(event.positionKey)) {
        throw new LedgerValidationError(`Jual melebihi posisi terbuka di ${event.ref}`);
      }
    }
  }

  private apply(event: LedgerEvent): void {
    const t = this.totals;
    switch (event.kind) {
      case 'deposit':
        t.deposits += event.usd;
        return;
      case 'withdrawal':
        t.withdrawals += event.usd;
        return;
      case 'internal_transfer':
        if (event.purpose === 'allocation') t.allocated += event.usd;
        else t.returned += event.usd;
        t.operatingExpenses += event.gasUsd;
        return;
      case 'fee_income':
        t.fee[event.source] += event.usd;
        return;
      case 'expense':
        t.operatingExpenses += event.usd;
        return;
      case 'trade':
        if (event.side === 'buy') this.buy(event);
        else this.sell(event);
    }
  }

  private buy(event: TradeEvent): void {
    const entryCosts = event.gasUsd + event.feesUsd;
    this.totals.entryCosts += entryCosts;
    const lots = this.lots.get(event.positionKey) ?? [];
    lots.push({ qtyRaw: event.tokenAmountRaw, costUsd: event.quoteUsd + entryCosts });
    this.lots.set(event.positionKey, lots);
  }

  private sell(event: TradeEvent): void {
    const lots = this.lots.get(event.positionKey)!;
    let remaining = event.tokenAmountRaw;
    let basis = 0n;
    while (remaining > 0n) {
      const lot = lots[0]!;
      const take = remaining < lot.qtyRaw ? remaining : lot.qtyRaw;
      // Taking the whole lot moves its exact cost, so rounding never leaks across sells.
      const cost = take === lot.qtyRaw ? lot.costUsd : proportion(lot.costUsd, take, lot.qtyRaw);
      basis += cost;
      lot.qtyRaw -= take;
      lot.costUsd -= cost;
      remaining -= take;
      if (lot.qtyRaw === 0n) lots.shift();
    }
    const exitCosts = event.gasUsd + event.feesUsd;
    this.totals.exitCosts += exitCosts;
    this.realized.push({
      ref: event.ref,
      positionKey: event.positionKey,
      proceedsUsd: event.quoteUsd,
      costBasisUsd: basis,
      exitCostsUsd: exitCosts,
      pnlUsd: event.quoteUsd - basis - exitCosts,
    });
  }
}
