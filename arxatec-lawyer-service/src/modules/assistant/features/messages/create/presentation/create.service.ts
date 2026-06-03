import type { Express, Response } from 'express';



import {

  AppError,

  buildHttpResponse,

  sseEvent,

} from '../../../../../../utils';

import {

  ASSISTANT_MESSAGES,

  HttpStatusCodes,

  PLANS_MIDDLEWARE_MESSAGES,

} from '../../../../../../constants';

import { logger } from '../../../../../../config';

import { assertWorkspaceAiCreditsAvailable } from '../../../../../../utils/plan_policy';

import type { PlanSnapshot } from '../../../../../../types';

import type { CreatePayload } from '../domain/create.payload';

import {

  isUnifiedRuntimeWithFilesEnabled,

  mergePayloadWithConversationFileIds,

  resolveCanonicalExistingFileIds,

  resolveClientAttachmentFileIds,

  resolveMessageAttachmentFileIds,

} from '../domain/message_file_ids.util';

import { validateConversationBelongsToWorkspace } from '../data/conversation.repository';

import { handleMessageWithFiles } from './file_upload.service';

import { saveMessageUser } from './message_ingest.service';

import { isAgentRuntimeEnabled } from '../../../../../../infrastructure/agent_runtime';

import { streamAgentRuntimeTurn } from './stream_agent_runtime.service';

import { streamAgentRuntimeWithFiles } from './stream_agent_runtime_with_files.service';

import { streamAssistantQueryAndSave } from './sse_stream.service';



export async function createService(

  data: CreatePayload,

  userId: string,

  workspaceId: string,

  res: Response,

  files?: Express.Multer.File[],

  plan?: PlanSnapshot,

  requestPath = '/',

): Promise<void> {

  try {

    if (!plan) {

      throw new AppError(

        PLANS_MIDDLEWARE_MESSAGES.PLAN_CONTEXT_REQUIRED_ERROR,

        HttpStatusCodes.FORBIDDEN.code,

      );

    }



    const conversationBelongsToWorkspace =

      await validateConversationBelongsToWorkspace(

        data.conversation_id,

        workspaceId,

      );



    if (!conversationBelongsToWorkspace) {

      throw new AppError(

        ASSISTANT_MESSAGES.CONVERSATION_NOT_FOUND,

        HttpStatusCodes.NOT_FOUND.code,

      );

    }



    const enrichedData = await mergePayloadWithConversationFileIds(data, workspaceId);

    const canonicalFileIds = resolveCanonicalExistingFileIds(enrichedData);

    const clientAttachmentFileIds = resolveClientAttachmentFileIds(data);

    const attachmentFileIds = resolveMessageAttachmentFileIds(enrichedData, data);

    const hasMultipart = (files?.length ?? 0) > 0;

    const hasClientAttachments = hasMultipart || clientAttachmentFileIds.length > 0;

    const hasAttachments = hasClientAttachments && (hasMultipart || attachmentFileIds.length > 0);

    const runtimeEnabled = isAgentRuntimeEnabled();

    const unifiedRuntimeFiles = isUnifiedRuntimeWithFilesEnabled() && runtimeEnabled;



    logger.info({

      msg: 'Validando créditos de IA antes de procesar mensaje del asistente',

      conversation_id: enrichedData.conversation_id,

      case_id: enrichedData.case_id ?? null,

      workspace_id: workspaceId,

      user_id: userId,

      has_files: hasMultipart,

      existing_file_ids_count: canonicalFileIds.length,

      file_id: enrichedData.file_id ?? null,

      agent_mode: enrichedData.agent_mode ?? null,

      unified_runtime_with_files: unifiedRuntimeFiles,

    });



    await assertWorkspaceAiCreditsAvailable(workspaceId);



    if (unifiedRuntimeFiles) {

      if (hasAttachments || canonicalFileIds.length > 0) {

        await streamAgentRuntimeWithFiles({

          data: enrichedData,

          files: files ?? [],

          userId,

          workspaceId,

          res,

          plan,

          existingFileIds: canonicalFileIds,

        });

        return;

      }



      await saveMessageUser(enrichedData, workspaceId);

      await streamAgentRuntimeTurn(enrichedData, userId, workspaceId, res, plan);

      return;

    }



    if (hasAttachments) {

      await handleMessageWithFiles(

        enrichedData,

        files ?? [],

        userId,

        workspaceId,

        res,

        plan,

        attachmentFileIds,

      );

      return;

    }



    await saveMessageUser(enrichedData, workspaceId);



    if (runtimeEnabled) {

      await streamAgentRuntimeTurn(enrichedData, userId, workspaceId, res, plan);

      return;

    }



    await streamAssistantQueryAndSave(enrichedData, userId, workspaceId, res, plan);

  } catch (error) {

    const statusCode =

      error instanceof AppError

        ? error.statusCode

        : HttpStatusCodes.INTERNAL_SERVER_ERROR.code;



    const message =

      error instanceof Error

        ? error.message

        : ASSISTANT_MESSAGES.UNKNOWN_ERROR;



    logger.error({

      msg: 'Error al procesar mensaje del asistente',

      error,

      status_code: statusCode,

      conversation_id: data.conversation_id,

      case_id: data.case_id ?? null,

      workspace_id: workspaceId,

      user_id: userId,

    });



    if (!res.headersSent) {

      res

        .status(statusCode)

        .json(buildHttpResponse(statusCode, message, requestPath));



      return;

    }



    if (!res.writableEnded) {

      res.write(sseEvent('error', message));

      res.end();

    }

  }

}


