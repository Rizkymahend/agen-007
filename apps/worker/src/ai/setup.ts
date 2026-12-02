import type { Queue } from 'bullmq';
import { AnthropicProvider, ClaudeAnalyzer, resolvePrice } from '@agen-007/ai';
import type { AppConfig } from '@agen-007/config';
import type { Repositories } from '@agen-007/database';
import { JOB_NAMES, type CandidateAnalysis, type Logger } from '@agen-007/shared';
import { runAiAnalysisJob, shouldAnalyze } from './analyze-job.js';

const AI_JOB_ATTEMPTS = 3;
const AI_JOB_BACKOFF_MS = 30_000;
const JOB_RETENTION = 200;

/**
 * Wires Claude analysis into the worker. Returns null when AI is not configured
 * (no ANTHROPIC_API_KEY or no daily budget): candidates then simply wait for human review.
 */
export function setupAi(
  config: Readonly<AppConfig>,
  repos: Repositories,
  queue: Queue,
  logger: Logger,
) {
  if (!config.ai.enabled) {
    logger.info(
      { apiKeyPresent: config.ai.apiKeyPresent },
      'ai analysis disabled (WAITING_FOR_CREDENTIALS or budget 0)',
    );
    return null;
  }
  const price = resolvePrice(config.ai.model, config.ai.priceOverride);
  const provider = new AnthropicProvider({
    model: config.ai.model,
    maxOutputTokens: config.ai.maxOutputTokens,
    effort: config.ai.effort,
    timeoutMs: config.ai.timeoutMs,
    maxRetries: config.ai.maxRetries,
  });
  const analyzer = new ClaudeAnalyzer(provider, repos.ai, {
    dailyBudgetMicroUsd: config.ai.dailyBudgetMicroUsd,
    price,
    maxOutputTokens: config.ai.maxOutputTokens,
  });
  logger.info(
    { model: config.ai.model, budgetMicroUsd: config.ai.dailyBudgetMicroUsd },
    'ai analysis enabled',
  );

  return {
    /** Scanner hook: queue an AI job for plausible new candidates (one job per candidate). */
    onCandidateCreated: async (candidateId: string, analysis: CandidateAnalysis) => {
      if (!shouldAnalyze(analysis, config.ai.minRuleScore)) return;
      await queue.add(
        JOB_NAMES.aiAnalyze,
        { candidateId },
        {
          jobId: `ai-${candidateId}`,
          attempts: AI_JOB_ATTEMPTS,
          backoff: { type: 'exponential', delay: AI_JOB_BACKOFF_MS },
          removeOnComplete: JOB_RETENTION,
          removeOnFail: JOB_RETENTION,
        },
      );
    },
    aiAnalyze: (candidateId: string) => runAiAnalysisJob({ repos, analyzer, logger }, candidateId),
  };
}
