import { buildWorkspaceApiPath } from "../config/apiUrls";
import { parseSseBlock, type ParsedSseEvent } from "../streaming/sseParse";
import { lawyerApiFetch } from "./lawyerApiFetch";

export const ARXATEC_WORD_CONTEXT_MARKER = "__ARXATEC_WORD_CONTEXT__";

import type { ParagraphAnchor } from "../office/documentMap";

export type AssistantStreamCallbacks = {
  onEvent: (event: ParsedSseEvent) => void;
};

export type PostAssistantMessageStreamParams = {
  apiBaseUrl: string;
  workspaceId: string;
  accessToken: string;
  conversationId: string;
  caseId?: string;
  userMessage: string;
  /** Modo RAG (Fase 2): instrucción corta + file_id. */
  fileId?: string;
  selectionText?: string;
  agentMode?: "corrector" | "redactor" | "analyst" | "default";
  /** Fase 5: anclas reales de párrafo Word (modo RAG). */
  paragraphAnchors?: ParagraphAnchor[];
  /** Modo legacy: JSON Word embebido tras el marcador. */
  wordContextJson?: string;
  callbacks: AssistantStreamCallbacks;
  signal?: AbortSignal;
};

/** Construye `content` corto (RAG) o legacy con marcador Word. */
export function buildAssistantMessageContent(params: {
  userMessage: string;
  fileId?: string;
  wordContextJson?: string;
}): { mode: "rag" | "legacy"; content: string } {
  const instruction = params.userMessage.trim();
  if (params.fileId) {
    return { mode: "rag", content: instruction };
  }

  const json = params.wordContextJson?.trim();
  if (!json) {
    throw new Error(
      "Modo legacy requiere wordContextJson (fallback __ARXATEC_WORD_CONTEXT__).",
    );
  }

  return {
    mode: "legacy",
    content: `${instruction}\n\n${ARXATEC_WORD_CONTEXT_MARKER}\n${json}`,
  };
}

/**
 * POST `/api/v1/:workspace_id/assistant/messages`
 * Soporta payload RAG (`file_id`, `selection_text`) o legacy (`__ARXATEC_WORD_CONTEXT__`).
 */
export async function postAssistantMessageStream(
  params: PostAssistantMessageStreamParams,
): Promise<void> {
  const url = buildWorkspaceApiPath(params.apiBaseUrl, params.workspaceId, "/assistant/messages");

  const { mode, content } = buildAssistantMessageContent({
    userMessage: params.userMessage,
    fileId: params.fileId,
    wordContextJson: params.wordContextJson,
  });

  const form = new FormData();
  form.set("conversation_id", params.conversationId);
  form.set("role", "lawyer");
  form.set("content", content);
  if (params.caseId) {
    form.set("case_id", params.caseId);
  }
  if (params.fileId) {
    form.set("file_id", params.fileId);
  }
  if (params.selectionText?.trim()) {
    form.set("selection_text", params.selectionText.trim());
  }
  if (params.agentMode) {
    form.set("agent_mode", params.agentMode);
  }
  if (params.paragraphAnchors?.length) {
    form.set("paragraph_anchors", JSON.stringify(params.paragraphAnchors));
  }

  console.debug("[arxatec-word-agent] SSE POST", {
    url,
    workspaceId: params.workspaceId,
    conversationId: params.conversationId,
    caseId: params.caseId ?? null,
    mode,
    fileId: params.fileId ?? null,
    contentLength: content.length,
    hasSelectionText: Boolean(params.selectionText?.trim()),
    paragraphAnchorsCount: params.paragraphAnchors?.length ?? 0,
  });

  const response = await lawyerApiFetch(url, {
    method: "POST",
    accessToken: params.accessToken,
    body: form,
    signal: params.signal,
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`assistant/messages HTTP ${response.status} ${errText}`.trim());
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error("La respuesta del asistente no incluye cuerpo legible (stream).");
  }

  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let separator: number;
    while ((separator = buffer.indexOf("\n\n")) >= 0) {
      const block = buffer.slice(0, separator);
      buffer = buffer.slice(separator + 2);
      const parsed = parseSseBlock(block);
      if (!parsed) continue;
      if (parsed.event === "error") {
        throw new Error(parsed.data || "Error del asistente (SSE error).");
      }
      params.callbacks.onEvent(parsed);
    }
  }
}
