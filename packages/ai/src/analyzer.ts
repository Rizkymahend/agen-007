import { createHash } from 'node:crypto';
import { PROMPT_VERSION, SYSTEM_PROMPT, InputTooLargeError, buildUserMessage } from './prompt.js';
import { AnthropicProvider } from './provider.js';
import type { AnalysisInput, ClaudeAnalysis } from './schema.js';
import { validateAnalysis } from './validator.js';
import { costMicroUsd, estimateInputTokens, type ModelPrice, type TokenUsage } from './usage.js';

export type AnalysisStatus = 'completed' | 'invalid' | 'refused' | 'truncated' | 'unparsed';

export interface AiAnalysisRecord {
  id: string;
  candidateId: string;
  cacheKey: string | null;
  model: string;
  promptVersion: string;
  status: AnalysisStatus;
  output: ClaudeAnalysis | null;
  errors: string[];
  costMicroUsd: number;
  createdAt: string;
}

export type NewAiAnalysis = Omit<AiAnalysisRecord, 'id' | 'createdAt'>;

export interface AiUsageEntry extends TokenUsage {
  provider: 'anthropic';
  model: string;
  kind: 'candidate_analysis';
  candidateId: string | null;
  costMicroUsd: number;
  status: AnalysisStatus;
}

/** Persistence the analyzer needs; implemented by @agen-007/database. */
export interface AiStore {
  findCompletedByCacheKey(cacheKey: string): Promise<AiAnalysisRecord | null>;
  saveAnalysis(record: NewAiAnalysis): Promise<AiAnalysisRecord>;
  recordUsage(entry: AiUsageEntry): Promise<void>;
  spentMicroUsdSince(since: Date): Promise<number>;
}

export interface AnalyzerConfig {
  /** 0 disables AI analysis entirely. */
  dailyBudgetMicroUsd: number;
  /** null = model price unknown: refuse to call rather than spend without a ceiling. */
  price: ModelPrice | null;
  maxOutputTokens: number;
}

export type AnalyzeResult =
  | { outcome: 'analyzed'; record: AiAnalysisRecord; cached: boolean }
  | {
      outcome: 'skipped';
      reason: 'budget_exceeded' | 'budget_unconfigured' | 'input_too_large';
      detail: string;
    };

const startOfUtcDay = (now: number) => {
  const d = new Date(now);
  d.setUTCHours(0, 0, 0, 0);
  return d;
};

/**
 * Orchestrates one Claude analysis: cache -> in-flight dedupe -> budget check -> call ->
 * usage accounting -> validation -> persistence. It only produces information; nothing
 * here can approve a candidate or trigger a transaction.
 */
export class ClaudeAnalyzer {
  private readonly inFlight = new Map<string, Promise<AnalyzeResult>>();

  constructor(
    private readonly provider: AnthropicProvider,
    private readonly store: AiStore,
    private readonly config: AnalyzerConfig,
    private readonly now: () => number = Date.now,
  ) {}

  async analyze(input: AnalysisInput): Promise<AnalyzeResult> {
    let message: string;
    try {
      message = buildUserMessage(input);
    } catch (error) {
      if (error instanceof InputTooLargeError) {
        return { outcome: 'skipped', reason: 'input_too_large', detail: error.message };
      }
      throw error;
    }
    const cacheKey = createHash('sha256')
      .update(`${this.provider.model}\n${PROMPT_VERSION}\n${message}`)
      .digest('hex');

    const cached = await this.store.findCompletedByCacheKey(cacheKey);
    if (cached) return { outcome: 'analyzed', record: cached, cached: true };

    const pending = this.inFlight.get(cacheKey);
    if (pending) return pending;
    const run = this.run(input, message, cacheKey).finally(() => this.inFlight.delete(cacheKey));
    this.inFlight.set(cacheKey, run);
    return run;
  }

  private async run(
    input: AnalysisInput,
    message: string,
    cacheKey: string,
  ): Promise<AnalyzeResult> {
    const { price, dailyBudgetMicroUsd, maxOutputTokens } = this.config;
    if (!price || dailyBudgetMicroUsd <= 0) {
      return {
        outcome: 'skipped',
        reason: 'budget_unconfigured',
        detail: !price
          ? `Harga model ${this.provider.model} tidak diketahui`
          : 'Anggaran harian AI = 0',
      };
    }
    const worstCase = costMicroUsd(
      {
        inputTokens: estimateInputTokens(SYSTEM_PROMPT.length + message.length),
        outputTokens: maxOutputTokens,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
      price,
    );
    const spent = await this.store.spentMicroUsdSince(startOfUtcDay(this.now()));
    if (spent + worstCase > dailyBudgetMicroUsd) {
      return {
        outcome: 'skipped',
        reason: 'budget_exceeded',
        detail: `Terpakai ${spent} + perkiraan ${worstCase} > anggaran ${dailyBudgetMicroUsd} micro-USD`,
      };
    }

    const result = await this.provider.analyze(SYSTEM_PROMPT, message);
    const cost = costMicroUsd(result.usage, price);
    const validation = result.kind === 'ok' ? validateAnalysis(result.output, input) : null;
    const status: AnalysisStatus =
      result.kind !== 'ok' ? result.kind : validation?.ok ? 'completed' : 'invalid';

    await this.store.recordUsage({
      provider: 'anthropic',
      model: result.model,
      kind: 'candidate_analysis',
      candidateId: input.candidateId,
      costMicroUsd: cost,
      status,
      ...result.usage,
    });
    const record = await this.store.saveAnalysis({
      candidateId: input.candidateId,
      // Only valid results are cacheable; failures may succeed on a later attempt.
      cacheKey: status === 'completed' ? cacheKey : null,
      model: result.model,
      promptVersion: PROMPT_VERSION,
      status,
      output: validation?.ok ? validation.value : null,
      errors:
        result.kind !== 'ok'
          ? [result.detail]
          : validation && !validation.ok
            ? validation.errors
            : [],
      costMicroUsd: cost,
    });
    return { outcome: 'analyzed', record, cached: false };
  }
}
