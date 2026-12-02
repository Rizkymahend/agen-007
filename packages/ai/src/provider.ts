import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { claudeAnalysisSchema, type ClaudeAnalysis } from './schema.js';
import type { TokenUsage } from './usage.js';

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export interface ProviderConfig {
  model: string;
  maxOutputTokens: number;
  effort: Effort;
  timeoutMs: number;
  maxRetries: number;
}

export type CallOutcome =
  | { kind: 'ok'; output: unknown; usage: TokenUsage; model: string }
  | {
      kind: 'refused' | 'truncated' | 'unparsed';
      usage: TokenUsage;
      model: string;
      detail: string;
    };

/** Errors after which retrying the same request cannot succeed. */
export class PermanentAiError extends Error {
  override name = 'PermanentAiError';
}
/** Errors worth retrying later (rate limits, overload, network). */
export class TransientAiError extends Error {
  override name = 'TransientAiError';
}

/** Minimal surface of the SDK client used here, so tests can inject a fake. */
export interface MessagesClient {
  messages: Pick<Anthropic['messages'], 'parse'>;
}

const toUsage = (u: Anthropic.Usage): TokenUsage => ({
  inputTokens: u.input_tokens,
  outputTokens: u.output_tokens,
  cacheReadTokens: u.cache_read_input_tokens ?? 0,
  cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
});

/** Wraps the official Anthropic SDK (Messages API + structured outputs). */
export class AnthropicProvider {
  constructor(
    private readonly config: ProviderConfig,
    private readonly client: MessagesClient = new Anthropic({
      timeout: config.timeoutMs,
      maxRetries: config.maxRetries,
    }),
  ) {}

  get model(): string {
    return this.config.model;
  }

  async analyze(system: string, userMessage: string): Promise<CallOutcome> {
    let response;
    try {
      response = await this.client.messages.parse({
        model: this.config.model,
        max_tokens: this.config.maxOutputTokens,
        system,
        messages: [{ role: 'user', content: userMessage }],
        output_config: {
          format: zodOutputFormat(claudeAnalysisSchema),
          effort: this.config.effort,
        },
      });
    } catch (error) {
      throw classifyError(error);
    }

    const usage = toUsage(response.usage);
    const model = response.model;
    if (response.stop_reason === 'refusal') {
      const category = response.stop_details?.category ?? 'unknown';
      return { kind: 'refused', usage, model, detail: `refusal (${category})` };
    }
    if (response.stop_reason === 'max_tokens') {
      return { kind: 'truncated', usage, model, detail: 'output mencapai max_tokens' };
    }
    const output: ClaudeAnalysis | null = response.parsed_output;
    if (output === null)
      return { kind: 'unparsed', usage, model, detail: 'JSON tidak dapat diparse' };
    return { kind: 'ok', output, usage, model };
  }
}

/** Maps SDK errors (most specific first) to retryable vs permanent. */
export function classifyError(error: unknown): Error {
  if (
    error instanceof Anthropic.AuthenticationError ||
    error instanceof Anthropic.PermissionDeniedError
  ) {
    return new PermanentAiError('Kredensial Anthropic ditolak');
  }
  if (error instanceof Anthropic.BadRequestError || error instanceof Anthropic.NotFoundError) {
    return new PermanentAiError(`Permintaan ditolak API: ${error.message}`);
  }
  if (error instanceof Anthropic.RateLimitError)
    return new TransientAiError('Rate limit Anthropic');
  if (error instanceof Anthropic.APIConnectionError) {
    return new TransientAiError(`Koneksi ke Anthropic gagal: ${error.message}`);
  }
  if (error instanceof Anthropic.APIError) {
    return (error.status ?? 500) >= 500
      ? new TransientAiError(`Anthropic ${error.status}`)
      : new PermanentAiError(`Anthropic ${error.status}: ${error.message}`);
  }
  return error instanceof Error ? error : new Error(String(error));
}
