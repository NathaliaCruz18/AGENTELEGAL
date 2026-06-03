import {
  ASSISTANT_DEFAULT_CHAT_MODEL,
  ASSISTANT_DEFAULT_CHAT_PROVIDER,
} from '../../../../../../constants/llm';
import { buildAssistantQueryPayload, type AssistantQueryPayload } from '../utils';
import type { CreatePayload } from '../domain/create.payload';
import {
  mergePayloadWithConversationFileIds,
  resolveQueryFileId,
} from '../domain/message_file_ids.util';
import { extractUserMessageFromContent } from '../domain/word_content.util';
import {
  getCaseDetails,
  getClientByCase,
  getEventsByCase,
  getNotesByCase,
  getTasksByCase,
  getUserDetails,
} from '../data/case_context.repository';
import { getConversationMessagesCount } from '../data/conversation.repository';

function withDefaultChatModel<T extends object>(payload: T) {
  return {
    ...payload,
    provider: ASSISTANT_DEFAULT_CHAT_PROVIDER,
    model: ASSISTANT_DEFAULT_CHAT_MODEL,
  };
}

export async function isFirstMessageInConversation(
  conversationId: string,
): Promise<boolean> {
  const messagesCount = await getConversationMessagesCount(conversationId);
  return messagesCount <= 1;
}

export async function buildSimpleQuery(
  data: CreatePayload,
  workspaceId: string,
): Promise<AssistantQueryPayload> {
  const enriched = await mergePayloadWithConversationFileIds(data, workspaceId);
  const fileId = resolveQueryFileId(enriched);
  const query = withDefaultChatModel({
    question: extractUserMessageFromContent(enriched.content),
    conversation_id: enriched.conversation_id,
    workspace_id: workspaceId,
  }) as AssistantQueryPayload;

  if (fileId) {
    query.file_id = fileId;
  }
  const selection = enriched.selection_text?.trim();
  if (selection) {
    query.selection_text = selection;
  }
  if (enriched.agent_mode) {
    query.agent_mode = enriched.agent_mode;
  }

  return query;
}

export async function buildQuery(
  data: CreatePayload,
  userId: string,
  workspaceId: string,
) {
  const enriched = await mergePayloadWithConversationFileIds(data, workspaceId);
  const [user] = await getUserDetails(userId);

  const fileId = resolveQueryFileId(enriched);
  const instruction = extractUserMessageFromContent(enriched.content);

  if (enriched.case_id) {
    const [caseWithContact, tasks, notes, events, caseDetail] = await Promise.all([
      getClientByCase(enriched.case_id),
      getTasksByCase(enriched.case_id),
      getNotesByCase(enriched.case_id),
      getEventsByCase(enriched.case_id),
      getCaseDetails(enriched.case_id),
    ]);

    const normalizedTasks = tasks.map((task) => ({
      ...task,
      title: task.title ?? '',
    }));

    return withDefaultChatModel(
      buildAssistantQueryPayload({
        data: { ...enriched, content: instruction },
        workspaceId,
        user,
        fileId,
        caseData: {
          caseId: enriched.case_id,
          clientByCase: caseWithContact
            ? {
              contact: caseWithContact.contact
                ? {
                  full_name: caseWithContact.contact.full_name ?? '',
                  email: caseWithContact.contact.email ?? '',
                  phone: caseWithContact.contact.phone ?? '',
                  dni: caseWithContact.contact.dni ?? '',
                }
                : null,
            }
            : null,
          tasks: normalizedTasks,
          notes,
          events,
          caseDetail,
        },
      }),
    );
  }

  return withDefaultChatModel(
    buildAssistantQueryPayload({
      data: { ...enriched, content: instruction },
      workspaceId,
      user,
      fileId,
    }),
  );
}