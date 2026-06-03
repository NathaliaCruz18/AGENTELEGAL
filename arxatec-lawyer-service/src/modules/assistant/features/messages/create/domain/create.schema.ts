import { z } from 'zod';
import { ACTOR_TYPE } from '../../../../../../types';
import { ASSISTANT_MESSAGES } from '../../../../../../constants';

const existingFileIdsSchema = z.preprocess((val: unknown) => {
  if (val === undefined || val === null || val === '') return undefined;
  if (Array.isArray(val)) {
    return val.filter((item): item is string => typeof item === 'string');
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return undefined;
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.filter((item): item is string => typeof item === 'string');
      }
    } catch {
      /* single field or comma-separated */
    }
    return trimmed.split(/[\s,]+/).filter(Boolean);
  }
  return undefined;
}, z.array(z.string().uuid()).max(20).optional());

export const ASSISTANT_AGENT_MODES = [
  'corrector',
  'redactor',
  'analyst',
  'default',
] as const;

export type AssistantAgentMode = (typeof ASSISTANT_AGENT_MODES)[number];

const paragraphAnchorSchema = z.object({
  rangeId: z.string(),
  index: z.number().int().nonnegative(),
  text: z.string(),
  isHeading: z.boolean().optional(),
});

const paragraphAnchorsSchema = z.preprocess((val: unknown) => {
  if (val === undefined || val === null || val === '') return undefined;
  if (Array.isArray(val)) return val;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return undefined;
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      return undefined;
    }
  }
  return undefined;
}, z.array(paragraphAnchorSchema).max(300).optional());

const CreateSchemaBase = z.object({
  conversation_id: z.string().uuid(ASSISTANT_MESSAGES.CONVERSATION_ID_INVALID_FORMAT_ERROR),
  case_id: z.string().uuid().optional(),
  role: z.nativeEnum(ACTOR_TYPE),
  content: z.string().min(1).max(10000, ASSISTANT_MESSAGES.CONTENT_MAX_LENGTH_ERROR),
  existing_file_ids: existingFileIdsSchema,
  /** Alias incremental: un solo archivo ya indexado en el workspace. */
  file_id: z.string().uuid().optional(),
  /** Fragmento seleccionado en Word (no sustituye RAG; reduce payload futuro). */
  selection_text: z
    .string()
    .max(8000, 'La selección no puede tener más de 8000 caracteres')
    .optional(),
  /** Modo agéntico solicitado por el cliente Word (Fase 1: contrato; runtime en fases posteriores). */
  agent_mode: z.enum(ASSISTANT_AGENT_MODES).optional(),
  /** Anclas de párrafo Word (Fase 5): JSON array enviado por el add-in en modo RAG. */
  paragraph_anchors: paragraphAnchorsSchema,
});

function mergeCanonicalFileIds(
  existing: string[] | undefined,
  fileId: string | undefined,
): string[] | undefined {
  const merged = [...new Set([...(existing ?? []), ...(fileId ? [fileId] : [])])];
  return merged.length > 0 ? merged : undefined;
}

/**
 * Valida el body y fusiona `file_id` → `existing_file_ids` (canónico, sin duplicados).
 * `file_id` se conserva en el payload para runtime y clientes incrementales.
 */
export const CreateSchema = CreateSchemaBase.transform((data) => ({
  ...data,
  existing_file_ids: mergeCanonicalFileIds(data.existing_file_ids, data.file_id),
}));

export type CreateSchemaType = z.infer<typeof CreateSchema>;
