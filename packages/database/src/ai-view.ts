import type { AiAnalysisRecord } from '@agen-007/ai';
import type { AiAnalysisView } from '@agen-007/shared';

export const toAiView = (record: AiAnalysisRecord | null): AiAnalysisView | null =>
  record
    ? {
        id: record.id,
        status: record.status,
        model: record.model,
        promptVersion: record.promptVersion,
        output: record.output as Record<string, unknown> | null,
        errors: record.errors,
        costMicroUsd: record.costMicroUsd,
        createdAt: record.createdAt,
      }
    : null;
