/**
 * Claude API cost accounting in integer micro-USD (1 USD = 1_000_000) — no floating point.
 * Prices are USD per million tokens, from Anthropic's published first-party rates.
 */
export interface ModelPrice {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

const usd = (perMillion: number) => Math.round(perMillion * 1_000_000); // micro-USD per MTok

const price = (input: number, output: number, cacheRead = input * 0.1): ModelPrice => ({
  input: usd(input),
  output: usd(output),
  cacheRead: usd(cacheRead),
  cacheWrite: usd(input * 1.25),
});

/** Known model prices (USD / MTok). Unknown models need explicit env prices to run. */
export const MODEL_PRICES: Readonly<Record<string, ModelPrice>> = Object.freeze({
  'claude-opus-5-5': price(4, 20, 0.2),
  'claude-sonnet-5-5': price(2, 10, 0.2),
  'claude-haiku-5-5': price(0.1, 0.5),
  'claude-fable-5-1': price(10, 50, 0.25),
  'claude-opus-5': price(5, 25),
});

export function resolvePrice(
  model: string,
  override?: { inputPerMTok: number | null; outputPerMTok: number | null },
): ModelPrice | null {
  if (override?.inputPerMTok != null && override.outputPerMTok != null) {
    return price(override.inputPerMTok, override.outputPerMTok);
  }
  return MODEL_PRICES[model] ?? null;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

/** Cost in micro-USD, rounded up so spend is never under-reported. */
export function costMicroUsd(usage: TokenUsage, p: ModelPrice): number {
  const total =
    BigInt(usage.inputTokens) * BigInt(p.input) +
    BigInt(usage.outputTokens) * BigInt(p.output) +
    BigInt(usage.cacheReadTokens) * BigInt(p.cacheRead) +
    BigInt(usage.cacheWriteTokens) * BigInt(p.cacheWrite);
  return Number((total + 999_999n) / 1_000_000n);
}

/** Conservative token estimate for budgeting before a call (~3 chars per token + overhead). */
export const estimateInputTokens = (chars: number): number => Math.ceil(chars / 3) + 800;

export const formatUsd = (micro: number): string => `$${(micro / 1_000_000).toFixed(4)}`;
