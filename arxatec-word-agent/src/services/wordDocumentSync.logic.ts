import {
  isFileProcessingFailed,
  isFileProcessingInProgress,
  isFileProcessingReady,
} from "../types/fileProcessing";
import type { FileProcessingStatus } from "../types/fileProcessing";

export const DEFAULT_POLL_INTERVAL_MS = 2500;
export const DEFAULT_POLL_TIMEOUT_MS = 90_000;
export const DEFAULT_UPLOAD_MAX_ATTEMPTS = 2;

export function mapProcessingStatusToSyncPhase(
  status: FileProcessingStatus | null | undefined,
): "indexing" | "ready" | "failed" {
  if (isFileProcessingReady(status)) return "ready";
  if (isFileProcessingFailed(status)) return "failed";
  if (isFileProcessingInProgress(status)) return "indexing";
  return "failed";
}

export function shouldContinuePolling(
  startedAtMs: number,
  nowMs: number,
  timeoutMs = DEFAULT_POLL_TIMEOUT_MS,
): boolean {
  return nowMs - startedAtMs < timeoutMs;
}

export type DocumentSyncAction = "reuse" | "poll" | "upload";

/** Decide si reutilizar file_id, reanudar polling o subir de nuevo. */
export function resolveDocumentSyncAction(
  cache: { contentHash: string; status: string } | null,
  contentHash: string,
): DocumentSyncAction {
  if (!cache || cache.contentHash !== contentHash) {
    return "upload";
  }
  if (cache.status === "ready") {
    return "reuse";
  }
  if (cache.status === "indexing") {
    return "poll";
  }
  return "upload";
}

export function delay(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException("Aborted", "AbortError"));
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
