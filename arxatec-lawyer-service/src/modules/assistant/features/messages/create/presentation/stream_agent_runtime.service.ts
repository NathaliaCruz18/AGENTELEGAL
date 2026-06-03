import type { Response } from 'express';



import { logger } from '../../../../../../config';

import type { PlanSnapshot } from '../../../../../../types';

import { executeAgentTurnWithRuntime } from '../../../../../../infrastructure/agent_runtime';

import type { CreatePayload } from '../domain/create.payload';

import { saveMessageAssistant } from './message_ingest.service';

import { recordRuntimeUsageMetas } from './assistant_usage.util';
import {
  buildAgentTurnInput,
  createRuntimeSseEmitter,
  ensureRuntimeSseHeaders,
} from './stream_agent_runtime.helpers';



/**

 * Ejecuta un turno del asistente vía @arxatec/agent-runtime (planificación, tools, RAG proxy).

 * Requiere AGENT_RUNTIME_ENABLED=true.

 */

export async function streamAgentRuntimeTurn(

  data: CreatePayload,

  userId: string,

  workspaceId: string,

  res: Response,

  plan?: PlanSnapshot,

): Promise<void> {

  ensureRuntimeSseHeaders(res);

  const { emit, getUsageMetas } = createRuntimeSseEmitter(res, {
    conversationId: data.conversation_id,
    workspaceId,
    userId,
  });



  if (data.agent_mode) {

    logger.debug({

      msg: 'agent_mode recibido en mensaje',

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
      plan,
      conversationId: data.conversation_id,
      caseId: data.case_id,
      assistantMessageId: assistantMessage.id,
      usageMetas: getUsageMetas(),
    });
  }

}


