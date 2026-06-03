import { describe, expect, it } from "vitest";

import { canReuseCachedFileId } from "./wordDocumentCache";
import {
  DEFAULT_POLL_TIMEOUT_MS,
  mapProcessingStatusToSyncPhase,
  resolveDocumentSyncAction,
  shouldContinuePolling,
} from "./wordDocumentSync.logic";
import { FILE_PROCESSING_STATUS } from "../types/fileProcessing";

describe("resolveDocumentSyncAction", () => {
  it("reutiliza file_id si hash igual y status ready", () => {
    expect(
      resolveDocumentSyncAction(
        { contentHash: "abc", status: "ready" },
        "abc",
      ),
    ).toBe("reuse");
  });

  it("reanuda polling si hash igual y status indexing", () => {
    expect(
      resolveDocumentSyncAction(
        { contentHash: "abc", status: "indexing" },
        "abc",
      ),
    ).toBe("poll");
  });

  it("sube de nuevo si cambió el hash", () => {
    expect(
      resolveDocumentSyncAction(
        { contentHash: "old", status: "ready" },
        "new",
      ),
    ).toBe("upload");
  });
});

describe("canReuseCachedFileId", () => {
  it("no reutiliza si el hash difiere", () => {
    expect(
      canReuseCachedFileId(
        { fileId: "f1", contentHash: "a", status: "ready", updatedAt: "" },
        "b",
      ),
    ).toBe(false);
  });
});

describe("mapProcessingStatusToSyncPhase", () => {
  it("mapea completed a ready", () => {
    expect(mapProcessingStatusToSyncPhase(FILE_PROCESSING_STATUS.COMPLETED)).toBe("ready");
  });

  it("mapea failed a failed", () => {
    expect(mapProcessingStatusToSyncPhase(FILE_PROCESSING_STATUS.FAILED)).toBe("failed");
  });
});

describe("shouldContinuePolling", () => {
  it("detiene polling tras timeout", () => {
    const start = 0;
    expect(shouldContinuePolling(start, DEFAULT_POLL_TIMEOUT_MS + 1)).toBe(false);
  });
});

describe("upload retry constant", () => {
  it("permite al menos 2 intentos de upload", async () => {
    const { DEFAULT_UPLOAD_MAX_ATTEMPTS } = await import("./wordDocumentSync.logic");
    expect(DEFAULT_UPLOAD_MAX_ATTEMPTS).toBeGreaterThanOrEqual(2);
  });
});
