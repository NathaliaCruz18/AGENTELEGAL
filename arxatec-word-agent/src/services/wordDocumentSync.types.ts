import type { ParagraphAnchor } from "../office/documentMap";
import type { WordDocumentContext } from "@arxatec/agent-runtime/contracts/word-context";

export type WordDocumentSyncPhase =
  | "idle"
  | "uploading"
  | "indexing"
  | "ready"
  | "failed";

export type WordDocumentReadyRag = {
  mode: "rag";
  fileId: string;
  selectionText?: string;
  anchors: ParagraphAnchor[];
};

export type WordDocumentReadyLegacy = {
  mode: "legacy";
  wordContextJson: string;
  anchors: ParagraphAnchor[];
  ctx: WordDocumentContext;
};

export type WordDocumentReadyResult = WordDocumentReadyRag | WordDocumentReadyLegacy;

export type WordDocumentSyncProgress = {
  phase: WordDocumentSyncPhase;
  message?: string;
};
