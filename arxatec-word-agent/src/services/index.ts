export { postAssistantMessageStream } from "./postAssistantMessageStream";
export type { PostAssistantMessageStreamParams } from "./postAssistantMessageStream";
export { ensureWordDocumentReady } from "./wordDocumentSync.service";
export type { EnsureWordDocumentReadyParams } from "./wordDocumentSync.service";
export type { WordDocumentSyncPhase, WordDocumentReadyResult } from "./wordDocumentSync.types";
export { lawyerApiFetch, parseLawyerApiJson } from "./lawyerApiFetch";
export {
  createAssistantConversation,
  ensureAssistantConversationId,
  needsNewAssistantConversation,
} from "./assistantConversations";
export { getWorkspaceCases } from "./cases";
export type { WordAgentCaseSummary, GetCasesPage } from "./cases";
