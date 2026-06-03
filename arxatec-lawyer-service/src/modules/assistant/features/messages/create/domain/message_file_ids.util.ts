import { isWordRuntimeWithFilesEnabled } from '../../../../../../infrastructure/word_agent/feature_flags';

import { getRecentConversationFileIds } from '../data/message.repository';

import type { CreatePayload } from './create.payload';



function uniqueUuids(ids: string[]): string[] {

  return [...new Set(ids.filter(Boolean))];

}



/**

 * Contrato canónico interno: `existing_file_ids` incluye `file_id` sin duplicados.

 */

export function resolveCanonicalExistingFileIds(

  data: Pick<CreatePayload, 'existing_file_ids' | 'file_id'>,

): string[] {

  return uniqueUuids([

    ...(data.existing_file_ids ?? []),

    ...(data.file_id ? [data.file_id] : []),

  ]);

}



/**

 * IDs que activan `handleMessageWithFiles` (legacy, flag OFF).

 *

 * Con `WORD_RUNTIME_WITH_FILES=false`:

 * - `file_id` sin otros adjuntos → referencia Word ya indexada → no usar pipeline de archivos.

 * - `file_id` + otros `existing_file_ids` → excluir solo el `file_id` Word.

 * - solo `existing_file_ids` (sin `file_id` en el request) → adjuntos reales de carpeta.

 */

export function resolveMessageAttachmentFileIds(

  enriched: Pick<CreatePayload, 'existing_file_ids' | 'file_id'>,

  original: Pick<CreatePayload, 'existing_file_ids' | 'file_id'> = enriched,

): string[] {

  const ids = resolveCanonicalExistingFileIds(enriched);



  if (!isWordRuntimeWithFilesEnabled() && original.file_id) {

    if (ids.length <= 1) {

      return [];

    }



    return ids.filter((id) => id !== original.file_id);

  }



  return ids;

}



/** Adjuntos enviados explícitamente en el request (antes de merge de conversación). */

export function resolveClientAttachmentFileIds(

  data: Pick<CreatePayload, 'existing_file_ids' | 'file_id'>,

): string[] {

  return resolveCanonicalExistingFileIds(data);

}



/** Alias de conveniencia para assistant/query (`file_id` singular en Python). */

export function resolveQueryFileId(

  data: Pick<CreatePayload, 'existing_file_ids' | 'file_id'>,

): string | undefined {

  const ids = resolveCanonicalExistingFileIds(data);

  return ids[0];

}



/**

 * IDs para runtime / RAG — source of truth: `existing_file_ids` canónico.

 */

export function resolveRuntimeFileIds(

  data: Pick<CreatePayload, 'existing_file_ids' | 'file_id'>,

): string[] | undefined {

  const ids = resolveCanonicalExistingFileIds(data);

  return ids.length > 0 ? ids : undefined;

}



/** Follow-ups: reutiliza file_ids de la conversación si el turno no los trae. */

export async function resolveConversationFileIds(

  data: CreatePayload,

  workspaceId: string,

): Promise<string[]> {

  const fromRequest = resolveCanonicalExistingFileIds(data);

  if (fromRequest.length > 0) {

    return fromRequest;

  }



  return getRecentConversationFileIds(data.conversation_id, workspaceId);

}



export async function mergePayloadWithConversationFileIds(

  data: CreatePayload,

  workspaceId: string,

): Promise<CreatePayload> {

  const canonical = resolveCanonicalExistingFileIds(data);

  if (canonical.length > 0) {

    return {

      ...data,

      existing_file_ids: canonical,

      file_id: data.file_id ?? canonical[0],

    };

  }



  const fromConversation = await resolveConversationFileIds(data, workspaceId);

  if (fromConversation.length === 0) {

    return data;

  }



  return {

    ...data,

    existing_file_ids: fromConversation,

    file_id: fromConversation[0],

  };

}



export function isUnifiedRuntimeWithFilesEnabled(): boolean {

  return isWordRuntimeWithFilesEnabled();

}


