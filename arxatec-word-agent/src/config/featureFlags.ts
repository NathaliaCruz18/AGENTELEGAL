/**
 * Flags del add-in (build-time vía webpack EnvironmentPlugin).
 * Deben alinearse con lawyer-service: WORD_RAG_UPLOAD_ENABLED, etc.
 */
export function isWordRagUploadEnabled(): boolean {
  const raw = process.env.ARXATEC_WORD_RAG_UPLOAD_ENABLED ?? "";
  return raw === "true" || raw === "1";
}

export function isWordInlineContextEnabled(): boolean {
  const raw = process.env.ARXATEC_WORD_INLINE_CONTEXT_ENABLED ?? "true";
  if (raw.trim() === "") return true;
  return raw === "true" || raw === "1";
}
