/**
 * Position exit evaluation and bounded-automation limits. Pure functions: they decide,
 * they never execute. Amounts are USD fixed-point bigints (see @agen-007/accounting).
 */
export type ExecutionMode = 'monitor' | 'dry_run' | 'approval' | 'bounded_auto';

export interface ExitPolicy {
  holdSeconds: number;
  takeProfitBps: number | null;
  stopLossBps: number | null;
  maxSlippageBps: number;
  minLiquidityUsd: bigint;
  maxGasUsd: bigint;
}

export interface ExitInput {
  mode: ExecutionMode;
  emergencyStop: boolean;
  /** Tokens from the owner's own launch always need a human to approve the sale. */
  ownLaunch: boolean;
  /** Time of the CONFIRMED acquisition (the hold timer starts here, not at submission). */
  acquiredAt: string;
  now: number;
  costBasisUsd: bigint;
  quote: { expectedOutUsd: bigint; priceImpactBps: number; liquidityUsd: bigint } | null;
  estimatedGasUsd: bigint;
  tokenBalanceRaw: bigint;
  policy: ExitPolicy;
}

export type ExitAction = 'hold' | 'pause' | 'simulate' | 'request_approval' | 'execute';

export interface ExitDecision {
  action: ExitAction;
  trigger: 'timer' | 'take_profit' | 'stop_loss' | null;
  reasons: string[];
  expectedPnlUsd: bigint | null;
}

const BPS = 10_000n;

/**
 * Evaluates whether a position should exit. Timer expiry only *starts* an evaluation; the
 * exit still has to pass every market check (liquidity, impact, gas, balance) or the
 * position pauses with the reasons recorded. Nothing here ever sells blindly.
 */
export function evaluateExit(input: ExitInput): ExitDecision {
  const { policy, quote } = input;
  const pause = (reasons: string[], expectedPnlUsd: bigint | null = null): ExitDecision => ({
    action: 'pause',
    trigger: null,
    reasons,
    expectedPnlUsd,
  });

  if (input.emergencyStop) return pause(['Emergency stop aktif']);
  if (input.tokenBalanceRaw <= 0n) return pause(['Saldo token kosong atau belum terkonfirmasi']);
  if (!quote) return pause(['Tidak ada quote harga']);

  const expectedPnlUsd = quote.expectedOutUsd - input.estimatedGasUsd - input.costBasisUsd;
  const pnlBps = input.costBasisUsd === 0n ? 0n : (expectedPnlUsd * BPS) / input.costBasisUsd;
  const heldMs = input.now - Date.parse(input.acquiredAt);
  if (Number.isNaN(heldMs)) return pause(['Waktu akuisisi tidak valid']);

  let trigger: ExitDecision['trigger'] = null;
  if (policy.takeProfitBps !== null && pnlBps >= BigInt(policy.takeProfitBps))
    trigger = 'take_profit';
  else if (policy.stopLossBps !== null && pnlBps <= -BigInt(policy.stopLossBps))
    trigger = 'stop_loss';
  else if (heldMs >= policy.holdSeconds * 1000) trigger = 'timer';
  if (!trigger) return { action: 'hold', trigger: null, reasons: [], expectedPnlUsd };

  const problems: string[] = [];
  if (quote.liquidityUsd < policy.minLiquidityUsd)
    problems.push('Likuiditas pool di bawah minimum');
  if (quote.priceImpactBps > policy.maxSlippageBps)
    problems.push('Price impact melebihi slippage maksimum');
  if (input.estimatedGasUsd > policy.maxGasUsd) problems.push('Gas melebihi batas');
  if (problems.length > 0) return { ...pause(problems, expectedPnlUsd), trigger };

  const base = { trigger, reasons: [] as string[], expectedPnlUsd };
  switch (input.mode) {
    case 'monitor':
    case 'dry_run':
      return { ...base, action: 'simulate' };
    case 'approval':
      return { ...base, action: 'request_approval' };
    case 'bounded_auto':
      return input.ownLaunch
        ? {
            ...base,
            action: 'request_approval',
            reasons: ['Token hasil launch sendiri: penjualan butuh persetujuan manual'],
          }
        : { ...base, action: 'execute' };
  }
}

export interface BoundedAutoLimits {
  maxPerTradeUsd: bigint;
  maxDailySpendUsd: bigint;
  maxDailyLossUsd: bigint;
  maxConcurrentSessions: number;
}

export interface BoundedAutoState {
  spentTodayUsd: bigint;
  realizedLossTodayUsd: bigint;
  openSessions: number;
}

/** Checks a new spend against configured limits. Limits are never raised automatically. */
export function checkBoundedAuto(
  amountUsd: bigint,
  limits: BoundedAutoLimits,
  state: BoundedAutoState,
): { allowed: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (amountUsd <= 0n) reasons.push('Jumlah harus positif');
  if (amountUsd > limits.maxPerTradeUsd) reasons.push('Melebihi batas per transaksi');
  if (state.spentTodayUsd + amountUsd > limits.maxDailySpendUsd)
    reasons.push('Melebihi batas belanja harian');
  if (state.realizedLossTodayUsd >= limits.maxDailyLossUsd)
    reasons.push('Batas kerugian harian tercapai');
  if (state.openSessions >= limits.maxConcurrentSessions)
    reasons.push('Sesi bersamaan sudah maksimum');
  return { allowed: reasons.length === 0, reasons };
}
