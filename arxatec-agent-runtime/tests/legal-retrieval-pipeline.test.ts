import { describe, expect, it, vi } from 'vitest';

import type { DocumentRetrievalPort } from '../src/application/ports/document_retrieval.port';
import { LegalRetrievalPipeline } from '../src/retrieval/legal-retrieval-pipeline';
import type { AssistantPort } from '../src/contracts';
import { LegalMemoryService } from '../src/legal-memory/legal-memory-service';
import { EpisodicMemoryStore } from '../src/memory/episodic-memory';
import { VectorMemoryStore } from '../src/memory/vector-memory';
import { EmbeddingService } from '../src/embeddings/embedding-service';
import { OpenAiClient } from '../src/openai/client';
import { loadRuntimeEnv } from '../src/config';

describe('LegalRetrievalPipeline Fase 5', () => {
  it('usa searchDocumentChunks cuando hay file_id', async () => {
    const documentRetrieval: DocumentRetrievalPort = {
      searchDocumentChunks: vi.fn().mockResolvedValue([
        {
          chunkId: 'chunk-1',
          fileId: 'file-abc',
          content: 'Cláusula de indemnización',
          score: 0.92,
          metadata: { paragraphIndex: 2, rangeId: 'p-2' },
        },
      ]),
    };

    const assistant = {
      streamQuery: vi.fn(),
      ingestMessage: vi.fn(),
      retrieveAndReason: vi.fn(),
    } satisfies AssistantPort;

    const env = loadRuntimeEnv({ NODE_ENV: 'test', OPENAI_API_KEY: '' });
    const openai = new OpenAiClient(env);
    const legalMemory = new LegalMemoryService(
      new EpisodicMemoryStore(),
      new VectorMemoryStore(8),
      new EmbeddingService(openai),
    );

    const pipeline = new LegalRetrievalPipeline(assistant, legalMemory, documentRetrieval);

    const bundle = await pipeline.retrieve({
      workspaceId: 'ws-1',
      runId: 'run-1',
      conversationId: 'conv-1',
      message: 'revisa cláusula',
      existingFileIds: ['file-abc'],
      selectionText: 'texto seleccionado',
    });

    expect(documentRetrieval.searchDocumentChunks).toHaveBeenCalledWith(
      expect.objectContaining({
        fileId: 'file-abc',
        workspaceId: 'ws-1',
        selectionText: 'texto seleccionado',
      }),
    );
    expect(bundle.taskType).toBe('word_file_rag');
    expect(bundle.retrieval?.some((h) => h.pointId === 'chunk-1')).toBe(true);
  });
});
