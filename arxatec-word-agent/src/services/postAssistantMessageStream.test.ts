import { describe, expect, it, vi } from "vitest";

vi.mock("./lawyerApiFetch", () => ({
  lawyerApiFetch: vi.fn(),
}));

import { lawyerApiFetch } from "./lawyerApiFetch";
import {
  ARXATEC_WORD_CONTEXT_MARKER,
  buildAssistantMessageContent,
  postAssistantMessageStream,
} from "./postAssistantMessageStream";

const baseParams = {
  apiBaseUrl: "https://localhost:3000/api/v1",
  workspaceId: "ws-1",
  accessToken: "token",
  conversationId: "conv-1",
  userMessage: "Corrige el contrato",
  callbacks: {
    onEvent: vi.fn(),
  },
};

function okEmptySseResponse(): Response {
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.close();
      },
    }),
    {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
    },
  );
}

describe("buildAssistantMessageContent", () => {
  it("en modo rag usa solo instrucción corta", () => {
    const hugeContext = JSON.stringify({ plainText: "A".repeat(25_000) });
    const result = buildAssistantMessageContent({
      userMessage: "  ajustar cláusula  ",
      fileId: "file-123",
      wordContextJson: hugeContext,
    });

    expect(result.mode).toBe("rag");
    expect(result.content).toBe("ajustar cláusula");
    expect(result.content).not.toContain("A".repeat(100));
  });

  it("en modo legacy agrega marcador + json", () => {
    const result = buildAssistantMessageContent({
      userMessage: "Revisar",
      wordContextJson: "{\"plainText\":\"x\"}",
    });

    expect(result.mode).toBe("legacy");
    expect(result.content).toContain(ARXATEC_WORD_CONTEXT_MARKER);
    expect(result.content).toContain("{\"plainText\":\"x\"}");
  });

  it("falla en legacy si falta wordContextJson", () => {
    expect(() =>
      buildAssistantMessageContent({
        userMessage: "Revisar",
      }),
    ).toThrow(/legacy requiere wordContextJson/i);
  });
});

describe("postAssistantMessageStream", () => {
  it("envía file_id + selection_text recortado en modo rag", async () => {
    const fetchMock = vi.mocked(lawyerApiFetch).mockResolvedValueOnce(okEmptySseResponse());

    await postAssistantMessageStream({
      ...baseParams,
      fileId: "file-abc",
      selectionText: "  texto seleccionado  ",
      wordContextJson: JSON.stringify({ plainText: "B".repeat(12_000) }),
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, request] = fetchMock.mock.calls[0];
    const form = request.body as FormData;
    expect(form.get("file_id")).toBe("file-abc");
    expect(form.get("selection_text")).toBe("texto seleccionado");
    expect(form.get("content")).toBe("Corrige el contrato");
  });

  it("envía fallback legacy con marcador cuando no hay file_id", async () => {
    const fetchMock = vi.mocked(lawyerApiFetch).mockResolvedValueOnce(okEmptySseResponse());

    await postAssistantMessageStream({
      ...baseParams,
      wordContextJson: "{\"plainText\":\"ctx\"}",
    });

    const [, request] = fetchMock.mock.calls[0];
    const form = request.body as FormData;
    const content = String(form.get("content") ?? "");
    expect(content).toContain(ARXATEC_WORD_CONTEXT_MARKER);
    expect(content).toContain("{\"plainText\":\"ctx\"}");
  });
});
