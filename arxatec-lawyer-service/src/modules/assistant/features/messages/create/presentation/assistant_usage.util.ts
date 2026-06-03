import { logger } from '../../../../../../config';
import { recordAiUsage } from '../../../../../../utils';
import {
  AI_ACTION,
  AI_PROVIDER,
  type AiAction,
  type AiProvider,
  type AiTokenUsage,
  type PlanSnapshot,
} from '../../../../../../types';

export type AssistantUsageMeta = AiTokenUsage & {
  action: AiAction;
  sequence: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isAiAction(value: unknown): value is AiAction {
  return (
    typeof value === 'string' &&
    Object.values(AI_ACTION).includes(value as AiAction)
  );
}

function isAiProvider(value: unknown): value is AiProvider {
  return (
    typeof value === 'string' &&
    Object.values(AI_PROVIDER).includes(value as AiProvider)
  );
}

function readNonNegativeInteger(
  source: Record<string, unknown>,
  key: string,
): number | undefined {
  const value = source[key];
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return undefined;
  }
  return Math.trunc(value);
}

export function parseAssistantUsageEvent(
  rawData: string,
  sequence: number,
): AssistantUsageMeta | null {
  try {
    const parsed: unknown = JSON.parse(rawData);
    if (!isRecord(parsed)) return null;

    const rawAction = parsed.action;
    const provider = parsed.provider;
    const model = parsed.model;

    const action =
      rawAction === undefined || rawAction === null
        ? AI_ACTION.CHAT
        : isAiAction(rawAction)
          ? rawAction
          : null;

    if (!action) return null;
    if (!isAiProvider(provider)) return null;
    if (typeof model !== 'string' || model.trim() === '') return null;

    const inputTokens = readNonNegativeInteger(parsed, 'input_tokens') ?? 0;
    const outputTokens = readNonNegativeInteger(parsed, 'output_tokens') ?? 0;
    const totalTokens = inputTokens + outputTokens;

    if (totalTokens <= 0) return null;

    return {
      action,
      sequence,
      provider,
      model,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      total_tokens: totalTokens,
    };
  } catch {
    return null;
  }
}

function buildAiUsageIdempotencyKey(params: {
  action: AiAction;
  conversationId: string;
  assistantMessageId: string;
  provider: AiProvider;
  model: string;
  sequence: number;
}): string {
  return [
    'assistant',
    params.action,
    `conversation:${params.conversationId}`,
    `message:${params.assistantMessageId}`,
    `provider:${params.provider}`,
    `model:${params.model}`,
    `sequence:${params.sequence}`,
  ].join(':');
}

/**
 * Registra usage SSE acumulado durante un turno runtime (paridad con sse_stream.service).
 */
export async function recordRuntimeUsageMetas(params: {
  workspaceId: string;
  userId: string;
  plan?: PlanSnapshot;
  conversationId: string;
  caseId?: string | null;
  assistantMessageId: string;
  usageMetas: AssistantUsageMeta[];
}): Promise<void> {
  const {
    workspaceId,
    userId,
    plan,
    conversationId,
    caseId,
    assistantMessageId,
    usageMetas,
  } = params;

  if (!plan) {
    logger.warn({
      msg: 'runtime_usage_skipped_no_plan',
      conversation_id: conversationId,
      assistant_message_id: assistantMessageId,
      workspace_id: workspaceId,
    });
    return;
  }

  if (usageMetas.length === 0) {
    logger.warn({
      msg: 'runtime_usage_emitted_empty',
      conversation_id: conversationId,
      assistant_message_id: assistantMessageId,
      workspace_id: workspaceId,
      user_id: userId,
    });
    return;
  }

  for (const usageMeta of usageMetas) {
    await recordAiUsage(
      {
        workspace_id: workspaceId,
        user_id: userId,
        credits_limit: Number(plan.credits_limit),
        action: usageMeta.action,
        provider: usageMeta.provider,
        model: usageMeta.model,
        input_tokens: usageMeta.input_tokens,
        output_tokens: usageMeta.output_tokens,
        total_tokens: usageMeta.total_tokens,
        reference_id: assistantMessageId,
        idempotency_key: buildAiUsageIdempotencyKey({
          action: usageMeta.action,
          conversationId,
          assistantMessageId,
          provider: usageMeta.provider,
          model: usageMeta.model,
          sequence: usageMeta.sequence,
        }),
      },
      { enforceLimit: false },
    );

    logger.info({
      msg: 'runtime_usage_emitted',
      conversation_id: conversationId,
      assistant_message_id: assistantMessageId,
      case_id: caseId ?? null,
      workspace_id: workspaceId,
      user_id: userId,
      action: usageMeta.action,
      provider: usageMeta.provider,
      model: usageMeta.model,
      total_tokens: usageMeta.total_tokens,
      sequence: usageMeta.sequence,
      retrieval_source: 'agent_runtime',
    });
  }
}
