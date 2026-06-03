import { isWordInlineContextEnabled } from '../../../../../../infrastructure/word_agent/feature_flags';
import type { CreatePayload } from './create.payload';

export const ARXATEC_WORD_CONTEXT_MARKER = '__ARXATEC_WORD_CONTEXT__';

/** Extrae el mensaje del abogado sin el bloque JSON embebido de Word. */
export function extractUserMessageFromContent(content: string): string {
  const markerIdx = content.indexOf(ARXATEC_WORD_CONTEXT_MARKER);
  if (markerIdx < 0) {
    return content.trim();
  }

  return content.slice(0, markerIdx).trim();
}

/** Elimina el marcador y el JSON de contexto Word del campo `content`. */
export function stripWordContextFromContent(content: string): string {
  return extractUserMessageFromContent(content);
}

/**
 * Prepara el payload de persistencia del mensaje de usuario.
 * Con `WORD_INLINE_CONTEXT_ENABLED=false` solo guarda la instrucción corta.
 */
function shouldPersistFullWordContent(data: CreatePayload): boolean {
  const hasRagFile = Boolean(
    data.file_id || (data.existing_file_ids && data.existing_file_ids.length > 0),
  );
  if (hasRagFile) {
    return false;
  }
  return isWordInlineContextEnabled();
}

export function prepareUserMessagePayloadForPersistence(
  data: CreatePayload,
): CreatePayload {
  if (shouldPersistFullWordContent(data)) {
    return data;
  }

  const stripped = stripWordContextFromContent(data.content);
  if (stripped.length === 0) {
    return data;
  }

  return {
    ...data,
    content: stripped,
  };
}
