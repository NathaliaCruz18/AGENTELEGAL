import type { Response } from 'express';



import { logger } from '../../../../../../config';

import { sseEvent } from '../../../../../../utils';
import {
  parseAssistantUsageEvent,
  type AssistantUsageMeta,
} from './assistant_usage.util';

import type { CreatePayload } from '../domain/create.payload';

import { resolveRuntimeFileIds } from '../domain/message_file_ids.util';

import {

  ARXATEC_WORD_CONTEXT_MARKER,

  extractUserMessageFromContent,

} from '../domain/word_content.util';

import {

  isWordInlineContextEnabled,

  isWordPatchAnchorsEnabled,

} from '../../../../../../infrastructure/word_agent/feature_flags';



export type RuntimeSseWriter = (event: { event: string; data: string }) => void | Promise<void>;

export type RuntimeSseEmitter = {
  emit: RuntimeSseWriter;
  getUsageMetas: () => AssistantUsageMeta[];
};

export function ensureRuntimeSseHeaders(res: Response): void {

  if (!res.headersSent) {

    res.setHeader('Content-Type', 'text/event-stream');

    res.setHeader('Cache-Control', 'no-cache');

    res.setHeader('Connection', 'keep-alive');

    res.flushHeaders();

  }

}



/** SSE writer con recolección de eventos `usage` para metering unificado (Fase 0). */
export function createRuntimeSseEmitter(
  res: Response,
  context: { conversationId: string; workspaceId: string; userId: string },
): RuntimeSseEmitter {
  const usageMetas: AssistantUsageMeta[] = [];

  const emit: RuntimeSseWriter = (event) => {
    if (event.event === 'usage') {
      const usage = parseAssistantUsageEvent(event.data, usageMetas.length);
      if (usage) {
        usageMetas.push(usage);
        logger.info({
          msg: 'runtime_usage_sse_collected',
          conversation_id: context.conversationId,
          workspace_id: context.workspaceId,
          user_id: context.userId,
          action: usage.action,
          total_tokens: usage.total_tokens,
          sequence: usage.sequence,
        });
      }
    }

    if (res.writableEnded) return;

    try {
      res.write(sseEvent(event.event, event.data));
    } catch (error) {
      logger.warn({
        msg: 'No se pudo escribir evento SSE del agent-runtime',
        event: event.event,
        conversation_id: context.conversationId,
        workspace_id: context.workspaceId,
        error,
      });
    }
  };

  return {
    emit,
    getUsageMetas: () => usageMetas,
  };
}

/** @deprecated Usar createRuntimeSseEmitter para metering; alias de compatibilidad. */
export function createRuntimeSseWriter(
  res: Response,
  context: { conversationId: string; workspaceId: string },
): RuntimeSseWriter {
  return createRuntimeSseEmitter(res, {
    ...context,
    userId: 'unknown',
  }).emit;
}



type ParagraphAnchorPayload = NonNullable<CreatePayload['paragraph_anchors']>[number];



function mapParagraphAnchors(

  anchors: ParagraphAnchorPayload[] | undefined,

): import('@arxatec/agent-runtime').WordDocumentContext['paragraphAnchors'] {

  if (!anchors?.length || !isWordPatchAnchorsEnabled()) {

    return undefined;

  }



  return anchors.map((anchor) => ({

    rangeId: anchor.rangeId,

    index: anchor.index,

    text: anchor.text,

    ...(anchor.isHeading !== undefined ? { isHeading: anchor.isHeading } : {}),

  }));

}



export function buildRuntimeWordContext(

  data: CreatePayload,

  userMessage: string,

  runtimeFileIds: string[] | undefined,

): import('@arxatec/agent-runtime').WordDocumentContext | undefined {

  const ragFileMode = Boolean(runtimeFileIds?.length);

  const paragraphAnchorsFromPayload = mapParagraphAnchors(data.paragraph_anchors);



  if (ragFileMode) {

    const selectionFromPayload = data.selection_text?.trim();

    const documentFileId = runtimeFileIds?.[0];



    const ctx: import('@arxatec/agent-runtime').WordDocumentContext = {

      version: '1',

      instruction: userMessage,

      ...(documentFileId ? { documentFileId } : {}),

      ...(selectionFromPayload ? { selectionText: selectionFromPayload } : {}),

      ...(paragraphAnchorsFromPayload?.length

        ? { paragraphAnchors: paragraphAnchorsFromPayload }

        : {}),

    };



    logger.info({

      msg: 'word_context_received',

      has_document_file_id: Boolean(documentFileId),

      paragraph_anchors_count: paragraphAnchorsFromPayload?.length ?? 0,

      has_selection_text: Boolean(selectionFromPayload),

      word_anchor_usage: Boolean(paragraphAnchorsFromPayload?.length),

    });



    return ctx;

  }



  if (isWordInlineContextEnabled()) {

    const wordIdx = data.content.indexOf(ARXATEC_WORD_CONTEXT_MARKER);

    let wordContext: import('@arxatec/agent-runtime').WordDocumentContext | undefined;



    if (wordIdx >= 0) {

      try {

        const jsonPart = data.content.slice(wordIdx + ARXATEC_WORD_CONTEXT_MARKER.length).trim();

        const parsed = JSON.parse(jsonPart) as import('@arxatec/agent-runtime').WordDocumentContext & {

          paragraphAnchors?: ParagraphAnchorPayload[];

        };

        if (parsed?.version === '1') {

          wordContext = {

            ...parsed,

            instruction: parsed.instruction || userMessage,

            paragraphAnchors:

              mapParagraphAnchors(parsed.paragraphAnchors) ?? parsed.paragraphAnchors,

          };

        }

      } catch {

        wordContext = { version: '1', instruction: userMessage };

      }

    }



    const selectionFromPayload = data.selection_text?.trim();

    if (selectionFromPayload) {

      return {

        version: '1',

        instruction: userMessage,

        ...wordContext,

        selectionText: wordContext?.selectionText ?? selectionFromPayload,

      };

    }



    if (wordContext) return wordContext;

    if (userMessage) return { version: '1', instruction: userMessage };

    return undefined;

  }



  const selectionFromPayload = data.selection_text?.trim();

  if (selectionFromPayload) {

    return {

      version: '1',

      instruction: userMessage,

      selectionText: selectionFromPayload,

    };

  }



  return undefined;

}



export function buildAgentTurnInput(

  data: CreatePayload,

  userId: string,

  workspaceId: string,

) {

  const userMessage = extractUserMessageFromContent(data.content);

  const runtimeFileIds = resolveRuntimeFileIds(data);

  const wordContext = buildRuntimeWordContext(data, userMessage, runtimeFileIds);



  return {

    userMessage,

    runtimeFileIds,

    wordContext,

    turnInput: {

      workspaceId,

      userId,

      conversationId: data.conversation_id,

      message: userMessage,

      role: data.role === 'client' ? ('client' as const) : ('lawyer' as const),

      caseId: data.case_id,

      wordContext,

      existingFileIds: runtimeFileIds,

      agentMode: data.agent_mode,

    },

  };

}


