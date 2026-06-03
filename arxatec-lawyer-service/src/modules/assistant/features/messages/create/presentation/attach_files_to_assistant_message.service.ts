import type { Express } from 'express';
import { axiosAssistantInstance } from '../../../../../../interceptors';
import { logger } from '../../../../../../config';
import { AppError } from '../../../../../../utils';
import {
  ASSISTANT_MESSAGES,
  DOCUMENTS_FOLDERS_MESSAGES,
  HttpStatusCodes,
} from '../../../../../../constants';
import { uploadFile } from '../../../../../../infrastructure';
import {
  createFile,
  createFileFolder,
  getWorkspaceStorage,
  incrementWorkspaceStorage,
} from '../../../../../documents/features/files/upload/data/upload.repository';
import { extractTextFromBuffer } from '../../../../../documents/shared/domain/text_extractor.service';
import { ACTOR_TYPE, MODULES_FILES, type PlanSnapshot } from '../../../../../../types';
import type { CreatePayload } from '../domain/create.payload';
import { prepareUserMessagePayloadForPersistence } from '../domain/word_content.util';
import {
  findAssistantFilesInFolder,
  markConversationNotDraft,
  resolveAssistantFolderForConversation,
} from '../data/conversation.repository';
import {
  createAssistantMessage,
  createAssistantMessageFiles,
  getFilesMetaByIds,
  saveTranscription,
  type FileMetaRow,
} from '../data/message.repository';

const INDEXED_STATUSES = new Set(['completed', 'partially_completed']);

export type AttachFilesResult = {
  messageUserId: string;
  attachedFileIds: string[];
  ingestSkippedFileIds: string[];
  assistantMessageFilesCount: number;
};

type FileIngestRow = FileMetaRow;

async function validateExistingFileIdsForAttachment(params: {
  workspaceId: string;
  folderId: string;
  existingFileIds: string[];
  strictAssistantFolder: boolean;
}): Promise<FileIngestRow[]> {
  const { workspaceId, folderId, existingFileIds, strictAssistantFolder } = params;

  if (existingFileIds.length === 0) return [];

  const rows = await getFilesMetaByIds(existingFileIds, workspaceId);
  const rowById = new Map(rows.map((r) => [r.id, r] as const));

  if (rows.length !== existingFileIds.length) {
    throw new AppError(
      ASSISTANT_MESSAGES.EXISTING_ASSISTANT_FILES_INVALID,
      HttpStatusCodes.BAD_REQUEST.code,
    );
  }

  if (strictAssistantFolder) {
    const validated = await findAssistantFilesInFolder(workspaceId, folderId, existingFileIds);
    if (validated.length !== existingFileIds.length) {
      throw new AppError(
        ASSISTANT_MESSAGES.EXISTING_ASSISTANT_FILES_INVALID,
        HttpStatusCodes.BAD_REQUEST.code,
      );
    }
  }

  return existingFileIds.map((id) => {
    const row = rowById.get(id);
    if (!row) {
      throw new AppError(
        ASSISTANT_MESSAGES.EXISTING_ASSISTANT_FILES_INVALID,
        HttpStatusCodes.BAD_REQUEST.code,
      );
    }
    return row;
  });
}

async function uploadAssistantMultipartFiles(params: {
  files: Express.Multer.File[];
  userId: string;
  workspaceId: string;
  folderId: string;
}): Promise<FileIngestRow[]> {
  const { files, userId, workspaceId, folderId } = params;
  const keyPrefix = `private/users/${userId}/folders/root/assistant/${folderId}`;
  const createdFiles: FileIngestRow[] = [];

  const totalSize = files.reduce((acc, file) => acc + file.size, 0);
  const workspaceStorage = await getWorkspaceStorage(workspaceId);

  if (workspaceStorage && totalSize > 0) {
    const currentUsed = workspaceStorage.storage_used;
    const limit = workspaceStorage.subscription?.plan.storage_limit;

    if (limit == null) {
      throw new AppError(
        DOCUMENTS_FOLDERS_MESSAGES.STORAGE_CAPACITY_VALIDATION_ERROR,
        HttpStatusCodes.INTERNAL_SERVER_ERROR.code,
      );
    }

    if (currentUsed + BigInt(totalSize) > limit) {
      throw new AppError(
        DOCUMENTS_FOLDERS_MESSAGES.STORAGE_QUOTA_EXCEEDED_ERROR,
        HttpStatusCodes.BAD_REQUEST.code,
      );
    }
  }

  for (const file of files) {
    const uploaded = await uploadFile(file, keyPrefix);

    const fileCreated = await createFile({
      name: file.originalname,
      workspaceId,
      mimeType: file.mimetype,
      size: file.size,
      key: uploaded.key,
      module: MODULES_FILES.ASSISTANT,
    });

    await createFileFolder(fileCreated.id, folderId);
    await incrementWorkspaceStorage(workspaceId, file.size);

    createdFiles.push({
      id: fileCreated.id,
      name: fileCreated.name,
      mime_type: fileCreated.mime_type,
      key: uploaded.key,
      processing_status: fileCreated.processing_status,
    });

    try {
      const extractedText = await extractTextFromBuffer(file.buffer, file.mimetype);
      if (extractedText) {
        await saveTranscription(fileCreated.id, extractedText);
      }
    } catch (error) {
      logger.error({
        msg: 'Error extracting transcription from assistant file',
        error,
        file_id: fileCreated.id,
        mime_type: file.mimetype,
      });
    }
  }

  return createdFiles;
}

async function dispatchMessageAndFileIngest(params: {
  data: CreatePayload;
  workspaceId: string;
  messageUserId: string;
  persistedContent: string;
  messageCreatedAt: string;
  filesForIngest: FileIngestRow[];
}): Promise<string[]> {
  const ingestSkipped: string[] = [];

  await axiosAssistantInstance.post('/messages/ingest', {
    conversation_id: params.data.conversation_id,
    workspace_id: params.workspaceId,
    message_id: params.messageUserId,
    message: params.persistedContent,
    role: ACTOR_TYPE.LAWYER,
    created_at: params.messageCreatedAt,
  });

  for (const file of params.filesForIngest) {
    const status = file.processing_status ?? 'queued';
    if (INDEXED_STATUSES.has(status)) {
      ingestSkipped.push(file.id);
      continue;
    }

    await axiosAssistantInstance.post('/file-messages/ingest', {
      file_url: file.key,
      conversation_id: params.data.conversation_id,
      workspace_id: params.workspaceId,
      file_id: file.id,
      file_name: file.name,
      mime_type: file.mime_type ?? 'application/octet-stream',
    });
  }

  return ingestSkipped;
}

/**
 * Persiste mensaje de usuario, junctions assistant_message_files e ingest condicional.
 * Reutilizable por runtime+files, uploads legacy y Word RAG.
 */
export async function attachFilesToAssistantMessage(params: {
  data: CreatePayload;
  files: Express.Multer.File[];
  userId: string;
  workspaceId: string;
  existingFileIds: string[];
  /** Word/unit files ya indexados: validar solo workspace, no carpeta assistant. */
  allowUnitModuleFiles?: boolean;
}): Promise<AttachFilesResult> {
  const existingFileIds = [...new Set(params.existingFileIds)];
  const hasMultipart = params.files.length > 0;

  if (!hasMultipart && existingFileIds.length === 0) {
    throw new AppError(
      'Se requiere al menos un archivo.',
      HttpStatusCodes.BAD_REQUEST.code,
    );
  }

  const folder = await resolveAssistantFolderForConversation(
    params.data.conversation_id,
    params.workspaceId,
  );

  const existingForMessage = await validateExistingFileIdsForAttachment({
    workspaceId: params.workspaceId,
    folderId: folder.id,
    existingFileIds,
    strictAssistantFolder: !params.allowUnitModuleFiles,
  });

  const createdFiles = hasMultipart
    ? await uploadAssistantMultipartFiles({
        files: params.files,
        userId: params.userId,
        workspaceId: params.workspaceId,
        folderId: folder.id,
      })
    : [];

  const allFilesForMessage = [...existingForMessage, ...createdFiles];
  const persistedUserMessage = prepareUserMessagePayloadForPersistence(params.data);
  const messageUser = await createAssistantMessage(persistedUserMessage);
  await markConversationNotDraft(params.data.conversation_id);

  const attachedFileIds = allFilesForMessage.map((f) => f.id);
  await createAssistantMessageFiles(messageUser.id, attachedFileIds);

  const ingestSkippedFileIds = await dispatchMessageAndFileIngest({
    data: params.data,
    workspaceId: params.workspaceId,
    messageUserId: messageUser.id,
    persistedContent: persistedUserMessage.content,
    messageCreatedAt:
      typeof messageUser.created_at === 'string'
        ? messageUser.created_at
        : ((messageUser.created_at as Date)?.toISOString?.() ?? ''),
    filesForIngest: allFilesForMessage,
  });

  logger.info({
    msg: 'attach_files_to_assistant_message',
    conversation_id: params.data.conversation_id,
    workspace_id: params.workspaceId,
    assistant_message_files_count: attachedFileIds.length,
    ingest_skipped: ingestSkippedFileIds.length,
    existing_file_ids_count: existingFileIds.length,
    uploaded_count: createdFiles.length,
  });

  return {
    messageUserId: messageUser.id,
    attachedFileIds,
    ingestSkippedFileIds,
    assistantMessageFilesCount: attachedFileIds.length,
  };
}
