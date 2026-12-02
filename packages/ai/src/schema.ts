import { z } from 'zod';

/**
 * Exact JSON shape Claude must return (enforced by structured outputs, then re-validated).
 * There is deliberately no way to express approval: `decision` can only ask for human
 * review or suggest rejection, and `authorization_status` can only be "unverified".
 */
export const claudeAnalysisSchema = z.object({
  project_name: z.string().max(80).nullable(),
  symbol: z.string().max(12).nullable(),
  description: z.string().max(600),
  source_account: z.string().max(15),
  source_post_id: z.string().max(32),
  launch_intent: z.boolean(),
  confidence_score: z.number().int().min(0).max(100),
  risk_score: z.number().int().min(0).max(100),
  risk_factors: z
    .array(
      z.object({
        code: z.string().max(40),
        severity: z.enum(['info', 'warn', 'high']),
        detail: z.string().max(240),
      }),
    )
    .max(12),
  duplicate_project_suspected: z.boolean(),
  authorization_status: z.literal('unverified'),
  decision: z.enum(['pending_review', 'reject_suggested']),
  reasoning: z.string().max(800),
});

export type ClaudeAnalysis = z.infer<typeof claudeAnalysisSchema>;

/** Normalized, deterministic-prefiltered data sent to Claude. Never raw provider payloads. */
export interface AnalysisInput {
  candidateId: string;
  post: { id: string; text: string; lang: string; postedAt: string; url: string };
  account: {
    username: string;
    displayName: string;
    description: string;
    followers: number | null;
    following: number | null;
    postCount: number | null;
    accountCreatedAt: string | null;
    verified: boolean | null;
  };
  recentPosts: string[];
  rules: {
    score: number;
    riskLevel: string;
    indicators: Array<{ code: string; severity: string; detail: string }>;
  };
}
