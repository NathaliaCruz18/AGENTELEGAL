import type { Express, Response } from 'express';

import { logger } from '../../../../../../config';
import type { PlanSnapshot } from '../../../../../../types';
import type { CreatePayload } from '../domain/create.payload';
import { attachFilesToAssistantMessage } from './attach_files_to_assistant_message.service';
import { streamAssistantQueryAndSave } from './sse_stream.service';

export async function handleMessageWithFiles(
  data: CreatePayload,
  files: Express.Multer.File[],
  userId: string,
  workspaceId: string,
  res: Response,
  plan: PlanSnapshot,
  existingFileIdsInput?: string[],
) {
  const existingFileIds = [...new Set(existingFileIdsInput ?? [])];

  const attachResult = await attachFilesToAssistantMessage({
    data,
    files,
    userId,
    workspaceId,
    existingFileIds,
    allowUnitModuleFiles: false,
  });

  logger.info({
    msg: 'handle_message_with_files_legacy',
    conversation_id: data.conversation_id,
    workspace_id: workspaceId,
    assistant_message_files_count: attachResult.assistantMessageFilesCount,
    ingest_skipped: attachResult.ingestSkippedFileIds.length,
  });

  const enrichedData: CreatePayload = {
    ...data,
    existing_file_ids: attachResult.attachedFileIds,
    file_id: attachResult.attachedFileIds[0] ?? data.file_id,
  };

  await streamAssistantQueryAndSave(enrichedData, userId, workspaceId, res, plan);
}
