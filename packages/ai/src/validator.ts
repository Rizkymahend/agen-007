import { claudeAnalysisSchema, type AnalysisInput, type ClaudeAnalysis } from './schema.js';

const SYMBOL = /^[A-Za-z0-9]{1,12}$/;

export type ValidationResult =
  { ok: true; value: ClaudeAnalysis } | { ok: false; errors: string[] };

/**
 * Backend validation of a model response. Structured outputs already guarantee the JSON
 * shape; this re-checks the shape (defense in depth) and the cross-field business rules
 * the schema cannot express. A response that fails here is never stored as an analysis.
 */
export function validateAnalysis(raw: unknown, input: AnalysisInput): ValidationResult {
  const parsed = claudeAnalysisSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
    };
  }
  const value = parsed.data;
  const errors: string[] = [];
  if (value.source_post_id !== input.post.id)
    errors.push('source_post_id tidak cocok dengan input');
  if (value.source_account.toLowerCase() !== input.account.username.toLowerCase()) {
    errors.push('source_account tidak cocok dengan input');
  }
  if (value.symbol !== null && !SYMBOL.test(value.symbol.replace(/^\$/, ''))) {
    errors.push('symbol tidak valid');
  }
  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      ...value,
      symbol: value.symbol === null ? null : value.symbol.replace(/^\$/, '').toUpperCase(),
      // The model cannot authorize anything; enforce it here regardless of what came back.
      authorization_status: 'unverified',
    },
  };
}
