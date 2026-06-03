import { exportWordDocumentAsDocx } from "../office/exportDocument";
import { captureWordDocumentContext } from "../office/wordContext";
import { indexDocumentParagraphs } from "../office/documentMap";
import { isWordRagUploadEnabled } from "../config/featureFlags";
import {
  canReuseCachedFileId,
  readWordDocumentCache,
  writeWordDocumentCache,
} from "./wordDocumentCache";
import { sha256HexFromBuffer } from "./wordDocumentHash";
import {
  DEFAULT_POLL_INTERVAL_MS,
  DEFAULT_POLL_TIMEOUT_MS,
  DEFAULT_UPLOAD_MAX_ATTEMPTS,
  delay,
  mapProcessingStatusToSyncPhase,
  resolveDocumentSyncAction,
  shouldContinuePolling,
} from "./wordDocumentSync.logic";
import type {
  WordDocumentReadyResult,
  WordDocumentSyncProgress,
} from "./wordDocumentSync.types";
import { getWorkspaceFileMeta, uploadWorkspaceFile } from "./workspaceFileApi";

export type EnsureWordDocumentReadyParams = {
  apiBaseUrl: string;
  workspaceId: string;
  accessToken: string;
  conversationId: string;
  instruction: string;
  onProgress?: (progress: WordDocumentSyncProgress) => void;
  signal?: AbortSignal;
};

async function buildLegacyPayload(instruction: string): Promise<WordDocumentReadyResult> {
  const anchors = await indexDocumentParagraphs();
  const ctx = await captureWordDocumentContext(instruction);
  const wordContextJson = JSON.stringify({ ...ctx, paragraphAnchors: anchors });
  return { mode: "legacy", wordContextJson, anchors, ctx };
}

async function pollUntilFileReady(params: {
  apiBaseUrl: string;
  workspaceId: string;
  accessToken: string;
  fileId: string;
  onProgress?: (progress: WordDocumentSyncProgress) => void;
  signal?: AbortSignal;
}): Promise<"ready" | "failed"> {
  const startedAt = Date.now();
  params.onProgress?.({ phase: "indexing", message: "Indexando documento en Arxatec…" });

  while (shouldContinuePolling(startedAt, Date.now(), DEFAULT_POLL_TIMEOUT_MS)) {
    const meta = await getWorkspaceFileMeta({
      apiBaseUrl: params.apiBaseUrl,
      workspaceId: params.workspaceId,
      accessToken: params.accessToken,
      fileId: params.fileId,
      signal: params.signal,
    });

    const phase = mapProcessingStatusToSyncPhase(meta.processing_status ?? null);
    if (phase === "ready") {
      params.onProgress?.({ phase: "ready", message: "Documento listo." });
      return "ready";
    }
    if (phase === "failed") {
      params.onProgress?.({ phase: "failed", message: "La indexación del documento falló." });
      return "failed";
    }

    await delay(DEFAULT_POLL_INTERVAL_MS, params.signal);
  }

  params.onProgress?.({
    phase: "failed",
    message: "Tiempo de espera agotado al indexar el documento.",
  });
  return "failed";
}

async function uploadWithRetry(params: {
  apiBaseUrl: string;
  workspaceId: string;
  accessToken: string;
  blob: Blob;
  fileName: string;
  replaceFileId?: string;
  signal?: AbortSignal;
}): Promise<{ fileId: string }> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= DEFAULT_UPLOAD_MAX_ATTEMPTS; attempt += 1) {
    try {
      const uploaded = await uploadWorkspaceFile({
        apiBaseUrl: params.apiBaseUrl,
        workspaceId: params.workspaceId,
        accessToken: params.accessToken,
        file: params.blob,
        fileName: params.fileName,
        replaceFileId: params.replaceFileId,
        signal: params.signal,
      });
      return { fileId: uploaded.id };
    } catch (error) {
      lastError = error;
      if (attempt >= DEFAULT_UPLOAD_MAX_ATTEMPTS) break;
      await delay(800, params.signal);
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

/**
 * Prepara el documento para el turno: RAG upload + indexación, o fallback legacy inline.
 */
export async function ensureWordDocumentReady(
  params: EnsureWordDocumentReadyParams,
): Promise<WordDocumentReadyResult> {
  if (!isWordRagUploadEnabled()) {
    return buildLegacyPayload(params.instruction);
  }

  params.onProgress?.({ phase: "uploading", message: "Preparando documento…" });

  try {
    const { buffer, fileName } = await exportWordDocumentAsDocx();
    const contentHash = await sha256HexFromBuffer(buffer);
    const cache = readWordDocumentCache(params.conversationId);
    const syncAction = resolveDocumentSyncAction(cache, contentHash);

    let fileId: string;

    if (syncAction === "reuse" && cache && canReuseCachedFileId(cache, contentHash)) {
      console.debug("[arxatec-word-agent] doc-sync", {
        action: "cache-reuse",
        conversationId: params.conversationId,
        fileId: cache.fileId,
      });
      params.onProgress?.({ phase: "ready", message: "Documento en caché (sin cambios)." });
      const ctx = await captureWordDocumentContext(params.instruction);
      const anchors = await indexDocumentParagraphs();
      return {
        mode: "rag",
        fileId: cache.fileId,
        selectionText: ctx.selectionText,
        anchors,
      };
    }

    if (syncAction === "poll" && cache) {
      fileId = cache.fileId;
      params.onProgress?.({ phase: "indexing", message: "Reanudando indexación…" });
    } else {
      const blob = new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      });

      params.onProgress?.({ phase: "uploading", message: "Subiendo documento…" });
      console.debug("[arxatec-word-agent] doc-sync", {
        action: "re-upload",
        conversationId: params.conversationId,
        contentHash,
        replaceFileId: cache?.fileId ?? null,
      });
      const uploaded = await uploadWithRetry({
        apiBaseUrl: params.apiBaseUrl,
        workspaceId: params.workspaceId,
        accessToken: params.accessToken,
        blob,
        fileName,
        replaceFileId: cache?.fileId,
        signal: params.signal,
      });
      fileId = uploaded.fileId;

      writeWordDocumentCache(params.conversationId, {
        fileId,
        contentHash,
        status: "indexing",
        updatedAt: new Date().toISOString(),
        fileName,
      });
    }

    const indexResult = await pollUntilFileReady({
      apiBaseUrl: params.apiBaseUrl,
      workspaceId: params.workspaceId,
      accessToken: params.accessToken,
      fileId,
      onProgress: params.onProgress,
      signal: params.signal,
    });

    if (indexResult !== "ready") {
      console.warn("[arxatec-word-agent] doc-sync", {
        action: "fallback-legacy",
        reason: "indexing-failed",
        conversationId: params.conversationId,
        fileId,
      });
      return buildLegacyPayload(params.instruction);
    }

    writeWordDocumentCache(params.conversationId, {
      fileId,
      contentHash,
      status: "ready",
      updatedAt: new Date().toISOString(),
      fileName,
    });

    const ctx = await captureWordDocumentContext(params.instruction);
    const anchors = await indexDocumentParagraphs();
    return {
      mode: "rag",
      fileId,
      selectionText: ctx.selectionText,
      anchors,
    };
  } catch (error) {
    console.warn("[arxatec-word-agent] doc-sync", {
      action: "fallback-legacy",
      reason: "sync-error",
      conversationId: params.conversationId,
      error: error instanceof Error ? error.message : String(error),
    });
    params.onProgress?.({
      phase: "failed",
      message: "No se pudo indexar; usando contexto local.",
    });
    return buildLegacyPayload(params.instruction);
  }
}
