import type { Express, Response } from 'express';

import { logger } from '../../../../../../config';
import type { PlanSnapshot } from '../../../../../../types';
import { executeAgentTurnWithRuntime } from '../../../../../../infrastructure/agent_runtime';
import type { CreatePayload } from '../domain/create.payload';
import {
  mergePayloadWithConversationFileIds,
  resolveCanonicalExistingFileIds,
} from '../domain/message_file_ids.util';
import { attachFilesToAssistantMessage } from './attach_files_to_assistant_message.service';
import { saveMessageAssistant, saveMessageUser } from './message_ingest.service';
import { recordRuntimeUsageMetas } from './assistant_usage.util';
import {
  buildAgentTurnInput,
  createRuntimeSseEmitter,
  ensureRuntimeSseHeaders,
} from './stream_agent_runtime.helpers';

export type StreamAgentRuntimeWithFilesParams = {
  data: CreatePayload;
  files: Express.Multer.File[];
  userId: string;
  workspaceId: string;
  res: Response;
  plan?: PlanSnapshot;
  existingFileIds: string[];
};

/**
 * Camino unificado Fase 4: runtime + archivos + RAG scoped + junctions + SSE + usage.
 */
export async function streamAgentRuntimeWithFiles(
  params: StreamAgentRuntimeWithFilesParams,
): Promise<void> {
  const { userId, workspaceId, res, files, existingFileIds } = params;

  let data = await mergePayloadWithConversationFileIds(params.data, workspaceId);
  const canonicalIds = resolveCanonicalExistingFileIds(data);
  const hasMultipart = files.length > 0;
  const hasExistingFiles = canonicalIds.length > 0;

  ensureRuntimeSseHeaders(res);
  const { emit, getUsageMetas } = createRuntimeSseEmitter(res, {
    conversationId: data.conversation_id,
    workspaceId,
    userId,
  });

  if (hasMultipart || hasExistingFiles) {
    const attachResult = await attachFilesToAssistantMessage({
      data,
      files,
      userId,
      workspaceId,
      existingFileIds: canonicalIds,
      allowUnitModuleFiles: !hasMultipart && hasExistingFiles,
    });

    data = {
      ...data,
      existing_file_ids: attachResult.attachedFileIds,
      file_id: attachResult.attachedFileIds[0] ?? data.file_id,
    };

    logger.info({
      msg: 'runtime_with_files',
      conversation_id: data.conversation_id,
      workspace_id: workspaceId,
      retrieval_mode: 'file_scoped',
      existing_file_ids_count: attachResult.attachedFileIds.length,
      assistant_message_files_count: attachResult.assistantMessageFilesCount,
      ingest_skipped: attachResult.ingestSkippedFileIds.length,
      followup_file_reuse: Boolean(params.data.file_id) ? false : canonicalIds.length > 0,
    });
  } else {
    await saveMessageUser(data, workspaceId);
  }

  if (data.agent_mode) {
    logger.debug({
      msg: 'runtime_with_files agent_mode',
      agent_mode: data.agent_mode,
      conversation_id: data.conversation_id,
      workspace_id: workspaceId,
    });
  }

  const { turnInput } = buildAgentTurnInput(data, userId, workspaceId);

  const result = await executeAgentTurnWithRuntime(turnInput, emit);

  if (result.completed && result.finalMessage) {
    const assistantMessage = await saveMessageAssistant(
      data.conversation_id,
      data.case_id,
      result.finalMessage,
      workspaceId,
    );

    await recordRuntimeUsageMetas({
      workspaceId,
      userId,
      plan: params.plan,
      conversationId: data.conversation_id,
      caseId: data.case_id,
      assistantMessageId: assistantMessage.id,
      usageMetas: getUsageMetas(),
    });
  }
}
