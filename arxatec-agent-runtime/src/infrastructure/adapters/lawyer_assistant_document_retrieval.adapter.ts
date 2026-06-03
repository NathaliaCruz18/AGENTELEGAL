import type {
  DocumentChunkResult,
  DocumentRetrievalPort,
} from '../../application/ports/document_retrieval.port';
import type { RuntimeEnv } from '../../config';
import { withRetry } from '../../retries';
import type { Logger } from '../../telemetry';
import { AgentRuntimeError } from '../../shared';

const DOCUMENT_SEARCH_TIMEOUT_MS = 30_000;

type DocumentSearchChunkDto = {
  chunk_id: string;
  file_id: string;
  content: string;
  score: number;
  metadata?: {
    paragraph_index?: number;
    range_id?: string;
    section_title?: string;
    page?: number;
  };
};

type DocumentSearchResponseDto = {
  chunks: DocumentSearchChunkDto[];
  file_id: string;
  workspace_id: string;
  conversation_id?: string;
};

function mapChunk(dto: DocumentSearchChunkDto): DocumentChunkResult {
  return {
    chunkId: dto.chunk_id,
    fileId: dto.file_id,
    content: dto.content,
    score: dto.score,
    metadata: dto.metadata
      ? {
          paragraphIndex: dto.metadata.paragraph_index,
          rangeId: dto.metadata.range_id,
          sectionTitle: dto.metadata.section_title,
          page: dto.metadata.page,
        }
      : undefined,
  };
}

export function createLawyerAssistantDocumentRetrievalAdapter(
  env: RuntimeEnv,
  logger?: Logger,
): DocumentRetrievalPort {
  const baseUrl = (env.ASSISTANT_API_URL ?? '').replace(/\/+$/, '');
  const token = env.ASSISTANT_SYNC_TOKEN;

  return {
    async searchDocumentChunks(input) {
      if (!baseUrl) {
        throw new AgentRuntimeError(
          'ASSISTANT_URL_MISSING',
          'ASSISTANT_API_URL no configurada para document retrieval',
        );
      }

      const started = Date.now();

      const chunks = await withRetry(
        'document-search',
        async () => {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), DOCUMENT_SEARCH_TIMEOUT_MS);

          try {
            const response = await fetch(`${baseUrl}/assistant/query/document-search`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...(token ? { 'x-assistant-token': token } : {}),
              },
              body: JSON.stringify({
                workspace_id: input.workspaceId,
                conversation_id: input.conversationId,
                file_id: input.fileId,
                query: input.query,
                selection_text: input.selectionText,
                limit: input.limit ?? 4,
              }),
              signal: controller.signal,
            });

            if (!response.ok) {
              const text = await response.text();
              throw new AgentRuntimeError('DOCUMENT_SEARCH_FAILED', text, response.status);
            }

            const body = (await response.json()) as DocumentSearchResponseDto;
            return (body.chunks ?? []).map(mapChunk);
          } finally {
            clearTimeout(timeoutId);
          }
        },
        { maxAttempts: 2, baseDelayMs: 400, maxDelayMs: 2500 },
      );

      logger?.info('document_chunk_retrieval', {
        file_id: input.fileId,
        workspace_id: input.workspaceId,
        conversation_id: input.conversationId,
        chunks_found: chunks.length,
        used_selection_text: Boolean(input.selectionText?.trim()),
        document_chunk_retrieval_ms: Date.now() - started,
        retrieval_source: 'assistant_document_search',
        selection_text_usage: Boolean(input.selectionText?.trim()),
        scoped_chunks_count: chunks.length,
      });

      return chunks;
    },
  };
}
