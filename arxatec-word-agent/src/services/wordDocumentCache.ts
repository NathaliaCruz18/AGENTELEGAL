import type { WordDocumentSyncPhase } from "./wordDocumentSync.types";

const CACHE_KEY_PREFIX = "arxatec.word.doc.v1";

export type WordDocumentCacheEntry = {
  fileId: string;
  contentHash: string;
  status: Extract<WordDocumentSyncPhase, "ready" | "indexing" | "failed">;
  updatedAt: string;
  fileName?: string;
};

function storageKey(conversationId: string): string {
  return `${CACHE_KEY_PREFIX}.${conversationId}`;
}

export function readWordDocumentCache(conversationId: string): WordDocumentCacheEntry | null {
  try {
    const raw = localStorage.getItem(storageKey(conversationId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WordDocumentCacheEntry;
    if (!parsed?.fileId || !parsed?.contentHash) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeWordDocumentCache(
  conversationId: string,
  entry: WordDocumentCacheEntry,
): void {
  localStorage.setItem(storageKey(conversationId), JSON.stringify(entry));
}

export function clearWordDocumentCache(conversationId: string): void {
  localStorage.removeItem(storageKey(conversationId));
}

export function canReuseCachedFileId(
  cache: WordDocumentCacheEntry | null,
  contentHash: string,
): cache is WordDocumentCacheEntry {
  return Boolean(cache && cache.contentHash === contentHash && cache.status === "ready");
}
