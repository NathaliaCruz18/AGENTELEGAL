import process from 'node:process';

export type WordFeatureFlagName =
  | 'WORD_RAG_UPLOAD_ENABLED'
  | 'WORD_INLINE_CONTEXT_ENABLED'
  | 'WORD_RUNTIME_WITH_FILES'
  | 'WORD_PATCH_ANCHORS_ENABLED'
  | 'WORD_PARAGRAPH_METADATA_ENABLED';

export function readEnvFlag(name: WordFeatureFlagName, defaultValue: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') {
    return defaultValue;
  }

  return raw === 'true' || raw === '1';
}

/** Fase 2+: upload/indexación automática del documento Word. Por defecto desactivado. */
export function isWordRagUploadEnabled(): boolean {
  return readEnvFlag('WORD_RAG_UPLOAD_ENABLED', false);
}

/**
 * Permite embeber `__ARXATEC_WORD_CONTEXT__` en `content` y persistirlo tal cual.
 * Fase 6: por defecto desactivado (RAG + runtime); activar solo para legacy.
 */
export function isWordInlineContextEnabled(): boolean {
  return readEnvFlag('WORD_INLINE_CONTEXT_ENABLED', false);
}

/**
 * Fase 4+: `file_id` en el mensaje dispara la rama de adjuntos (`handleMessageWithFiles`).
 * Por defecto desactivado para no alterar el routing actual.
 */
export function isWordRuntimeWithFilesEnabled(): boolean {
  return readEnvFlag('WORD_RUNTIME_WITH_FILES', false);
}

/** Fase 5: parches alineados con paragraphAnchors reales de Word. */
export function isWordPatchAnchorsEnabled(): boolean {
  return readEnvFlag('WORD_PATCH_ANCHORS_ENABLED', true);
}

/** Fase 5: metadata paragraph_index/range_id en ingest (lectura en runtime). */
export function isWordParagraphMetadataEnabled(): boolean {
  return readEnvFlag('WORD_PARAGRAPH_METADATA_ENABLED', true);
}
