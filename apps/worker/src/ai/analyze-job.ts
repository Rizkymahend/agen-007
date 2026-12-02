import {
  PermanentAiError,
  TransientAiError,
  type AnalysisInput,
  type ClaudeAnalyzer,
} from '@agen-007/ai';
import type { Repositories } from '@agen-007/database';
import {
  HUMAN_FINAL_STATUSES,
  type CandidateAnalysis,
  type CandidateDetail,
  type Logger,
} from '@agen-007/shared';

const RECENT_POSTS_FOR_AI = 8;

/** Deterministic gate: only plausible candidates are worth an AI call. */
export function shouldAnalyze(analysis: CandidateAnalysis, minRuleScore: number): boolean {
  return (
    analysis.recommendation !== 'ignore' &&
    analysis.riskLevel !== 'critical' &&
    analysis.score >= minRuleScore
  );
}

export function buildAnalysisInput(detail: CandidateDetail, recent: string[]): AnalysisInput {
  return {
    candidateId: detail.id,
    post: {
      id: detail.post.xPostId,
      text: detail.post.text,
      lang: detail.post.lang,
      postedAt: detail.post.postedAt,
      url: detail.post.url,
    },
    account: {
      username: detail.account.username,
      displayName: detail.account.displayName,
      description: detail.account.description,
      followers: detail.account.followers,
      following: detail.account.following,
      postCount: detail.account.postCount,
      accountCreatedAt: detail.account.accountCreatedAt,
      verified: detail.account.verified,
    },
    recentPosts: recent,
    rules: {
      score: detail.analysis.score,
      riskLevel: detail.analysis.riskLevel,
      indicators: detail.analysis.indicators,
    },
  };
}

export interface AiJobDeps {
  repos: Repositories;
  analyzer: ClaudeAnalyzer;
  logger: Logger;
}

export type AiJobOutcome =
  'missing' | 'already_decided' | 'completed' | 'skipped' | 'not_completed' | 'failed';

/**
 * Runs one AI analysis for a candidate and stores the summary. The resulting status is at
 * most `pending_review` or `duplicate`; approval is always a human action. Transient API
 * errors are re-thrown so BullMQ retries the job with backoff.
 */
export async function runAiAnalysisJob(
  deps: AiJobDeps,
  candidateId: string,
): Promise<AiJobOutcome> {
  const { repos, analyzer, logger } = deps;
  const detail = await repos.candidates.get(candidateId);
  if (!detail) return 'missing';
  if (HUMAN_FINAL_STATUSES.includes(detail.status)) return 'already_decided';

  const keep = {
    aiScore: detail.aiScore,
    aiRiskScore: detail.aiRiskScore,
    aiDecision: detail.aiDecision,
  };
  await repos.candidates.applyAiResult(candidateId, {
    ...keep,
    aiStatus: 'analyzing',
    status: 'analyzing',
  });

  const recent = (await repos.x.recentPostsByAccount(detail.account.id, RECENT_POSTS_FOR_AI + 1))
    .filter((p) => p.id !== detail.post.id)
    .slice(0, RECENT_POSTS_FOR_AI)
    .map((p) => p.text);

  try {
    const result = await analyzer.analyze(buildAnalysisInput(detail, recent));
    if (result.outcome === 'skipped') {
      await repos.candidates.applyAiResult(candidateId, {
        ...keep,
        aiStatus: result.reason,
        status: 'pending_review',
      });
      logger.info({ candidateId, reason: result.reason }, 'ai analysis skipped');
      return 'skipped';
    }
    const { record } = result;
    if (record.status === 'completed' && record.output) {
      const out = record.output;
      await repos.candidates.applyAiResult(candidateId, {
        aiStatus: 'completed',
        aiScore: out.confidence_score,
        aiRiskScore: out.risk_score,
        aiDecision: out.decision,
        status: out.duplicate_project_suspected ? 'duplicate' : 'pending_review',
      });
      return 'completed';
    }
    await repos.candidates.applyAiResult(candidateId, {
      ...keep,
      aiStatus: record.status,
      status: 'pending_review',
    });
    logger.warn(
      { candidateId, status: record.status, errors: record.errors },
      'ai analysis not completed',
    );
    return 'not_completed';
  } catch (error) {
    if (error instanceof TransientAiError) {
      await repos.candidates.applyAiResult(candidateId, {
        ...keep,
        aiStatus: 'retrying',
        status: 'new',
      });
      throw error;
    }
    const message = error instanceof PermanentAiError ? error.message : String(error);
    await repos.candidates.applyAiResult(candidateId, {
      ...keep,
      aiStatus: 'failed',
      status: 'pending_review',
    });
    logger.error({ candidateId, err: message }, 'ai analysis failed');
    return 'failed';
  }
}
