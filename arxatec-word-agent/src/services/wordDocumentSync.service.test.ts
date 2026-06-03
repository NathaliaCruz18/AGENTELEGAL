import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../config/featureFlags", () => ({
  isWordRagUploadEnabled: vi.fn(() => true),
}));

vi.mock("../office/exportDocument", () => ({
  exportWordDocumentAsDocx: vi.fn(),
}));

vi.mock("../office/wordContext", () => ({
  captureWordDocumentContext: vi.fn(),
}));

vi.mock("../office/documentMap", () => ({
  indexDocumentParagraphs: vi.fn(),
}));

vi.mock("./workspaceFileApi", () => ({
  uploadWorkspaceFile: vi.fn(),
  getWorkspaceFileMeta: vi.fn(),
}));

vi.mock("./wordDocumentSync.logic", async (importOriginal) => {
  const mod = await importOriginal<typeof import("./wordDocumentSync.logic")>();
  return {
    ...mod,
    delay: () => Promise.resolve(),
    DEFAULT_POLL_INTERVAL_MS: 5,
    DEFAULT_POLL_TIMEOUT_MS: 40,
  };
});

import { isWordRagUploadEnabled } from "../config/featureFlags";
import { exportWordDocumentAsDocx } from "../office/exportDocument";
import { captureWordDocumentContext } from "../office/wordContext";
import { indexDocumentParagraphs } from "../office/documentMap";
import { writeWordDocumentCache } from "./wordDocumentCache";
import { sha256HexFromBuffer } from "./wordDocumentHash";
import { ensureWordDocumentReady } from "./wordDocumentSync.service";
import { getWorkspaceFileMeta, uploadWorkspaceFile } from "./workspaceFileApi";
import { FILE_PROCESSING_STATUS } from "../types/fileProcessing";

const baseParams = {
  apiBaseUrl: "https://localhost:3000/api/v1",
  workspaceId: "ws-1",
  accessToken: "token",
  conversationId: "conv-1",
  instruction: "Corrige cláusula",
};

describe("ensureWordDocumentReady", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(isWordRagUploadEnabled).mockReturnValue(true);
    vi.mocked(indexDocumentParagraphs).mockResolvedValue([]);
    vi.mocked(captureWordDocumentContext).mockResolvedValue({
      version: "1",
      instruction: "Corrige cláusula",
      selectionText: "sel",
    });
    localStorage.clear();
  });

  it("usa legacy si RAG upload está desactivado", async () => {
    vi.mocked(isWordRagUploadEnabled).mockReturnValue(false);

    const result = await ensureWordDocumentReady(baseParams);

    expect(result.mode).toBe("legacy");
    expect(exportWordDocumentAsDocx).not.toHaveBeenCalled();
  });

  it("fallback legacy si export falla", async () => {
    vi.mocked(exportWordDocumentAsDocx).mockRejectedValue(new Error("export fail"));

    const result = await ensureWordDocumentReady(baseParams);

    expect(result.mode).toBe("legacy");
    expect(result).toHaveProperty("wordContextJson");
  });

  it("fallback legacy si polling agota timeout", async () => {
    const buffer = new ArrayBuffer(8);
    vi.mocked(exportWordDocumentAsDocx).mockResolvedValue({
      buffer,
      fileName: "doc.docx",
    });
    vi.mocked(uploadWorkspaceFile).mockResolvedValue({
      id: "file-1",
      name: "doc.docx",
      processing_status: FILE_PROCESSING_STATUS.QUEUED,
    });
    vi.mocked(getWorkspaceFileMeta).mockResolvedValue({
      id: "file-1",
      name: "doc.docx",
      processing_status: FILE_PROCESSING_STATUS.PROCESSING,
    });

    const result = await ensureWordDocumentReady({
      ...baseParams,
      onProgress: vi.fn(),
    });

    expect(result.mode).toBe("legacy");
  });

  it("no re-sube si hash igual y cache ready", async () => {
    const buffer = new ArrayBuffer(8);
    const contentHash = await sha256HexFromBuffer(buffer);
    writeWordDocumentCache(baseParams.conversationId, {
      fileId: "cached-file",
      contentHash,
      status: "ready",
      updatedAt: new Date().toISOString(),
    });

    vi.mocked(exportWordDocumentAsDocx).mockResolvedValue({
      buffer,
      fileName: "doc.docx",
    });

    const result = await ensureWordDocumentReady(baseParams);

    expect(result.mode).toBe("rag");
    if (result.mode === "rag") {
      expect(result.fileId).toBe("cached-file");
    }
    expect(uploadWorkspaceFile).not.toHaveBeenCalled();
  });

  it("devuelve rag ready cuando indexación completa", async () => {
    const buffer = new ArrayBuffer(8);
    vi.mocked(exportWordDocumentAsDocx).mockResolvedValue({
      buffer,
      fileName: "doc.docx",
    });
    vi.mocked(uploadWorkspaceFile).mockResolvedValue({
      id: "file-ready",
      name: "doc.docx",
      processing_status: FILE_PROCESSING_STATUS.COMPLETED,
    });
    vi.mocked(getWorkspaceFileMeta).mockResolvedValue({
      id: "file-ready",
      name: "doc.docx",
      processing_status: FILE_PROCESSING_STATUS.COMPLETED,
    });

    const result = await ensureWordDocumentReady(baseParams);

    expect(result.mode).toBe("rag");
    if (result.mode === "rag") {
      expect(result.fileId).toBe("file-ready");
    }
  });

  it("reintenta upload tras fallo inicial", async () => {
    const buffer = new ArrayBuffer(8);
    vi.mocked(exportWordDocumentAsDocx).mockResolvedValue({
      buffer,
      fileName: "doc.docx",
    });
    vi.mocked(uploadWorkspaceFile)
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce({
        id: "file-retry",
        name: "doc.docx",
        processing_status: FILE_PROCESSING_STATUS.QUEUED,
      });
    vi.mocked(getWorkspaceFileMeta).mockResolvedValue({
      id: "file-retry",
      processing_status: FILE_PROCESSING_STATUS.COMPLETED,
    });

    const result = await ensureWordDocumentReady(baseParams);

    expect(result.mode).toBe("rag");
    expect(uploadWorkspaceFile).toHaveBeenCalledTimes(2);
  });
});
