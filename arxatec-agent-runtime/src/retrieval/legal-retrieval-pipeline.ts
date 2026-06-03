import type { AssistantPort, ExplainabilityBundle, RetrievalHit } from '../contracts';
import type { DocumentRetrievalPort } from '../application/ports/document_retrieval.port';
import type { LegalMemoryService } from '../legal-memory/legal-memory-service';
import type { Logger } from '../telemetry';
import { createStepId, isoNow } from '../shared';

export class LegalRetrievalPipeline {
  constructor(
    private readonly assistant: AssistantPort,
    private readonly legalMemory: LegalMemoryService,
    private readonly documentRetrieval?: DocumentRetrievalPort,
    private readonly logger?: Logger,
  ) {}

  async retrieve(input: {
    workspaceId: string;
    runId: string;
    conversationId: string;
    message: string;
    caseId?: string;
    wordContext?: import('../contracts').WordDocumentContext;
    existingFileIds?: string[];
    selectionText?: string;
  }): Promise<ExplainabilityBundle> {
    const memoryHits = await this.legalMemory.recallSimilar(input.workspaceId, input.message);

    const primaryFileId =
      input.existingFileIds?.[0] ?? input.wordContext?.documentFileId;

    if (primaryFileId && this.documentRetrieval) {
      const started = Date.now();
      try {
        const chunks = await this.documentRetrieval.searchDocumentChunks({
          workspaceId: input.workspaceId,
          conversationId: input.conversationId,
          fileId: primaryFileId,
          query: input.message,
          selectionText: input.selectionText ?? input.wordContext?.selectionText,
          limit: 4,
        });

        const chunkHits: RetrievalHit[] = chunks.map((chunk) => ({
          collection: 'files',
          pointId: chunk.chunkId,
          score: chunk.score,
          excerpt: chunk.content.slice(0, 400),
          title: chunk.metadata?.rangeId,
          citation: chunk.metadata?.paragraphIndex?.toString(),
        }));

        this.logger?.info('reasoning_retrieve_scoped', {
          file_id: primaryFileId,
          scoped_retrieval: true,
          scoped_chunks_count: chunks.length,
          document_chunk_retrieval_ms: Date.now() - started,
          retrieval_source: 'document_search',
          selection_text_usage: Boolean(input.selectionText ?? input.wordContext?.selectionText),
        });

        return {
          intent: input.message.slice(0, 120),
          taskType: 'word_file_rag',
          reasoningSteps: [
            {
              id: createStepId('step'),
              label: 'Recuperación scoped por file_id',
              detail: `${chunks.length} chunks del documento ${primaryFileId}`,
              ts: isoNow(),
            },
          ],
          retrieval: this.mergeHits(memoryHits, chunkHits),
          risks: [],
          confidence: chunks.length > 0 ? 0.9 : 0.6,
        };
      } catch (error) {
        this.logger?.warn('document_chunk_retrieval_failed', {
          file_id: primaryFileId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    if (primaryFileId) {
      return {
        intent: input.message.slice(0, 120),
        taskType: 'word_file_rag',
        reasoningSteps: [
          {
            id: createStepId('step'),
            label: 'Recuperación por file_id',
            detail: `Documento indexado ${primaryFileId} (fallback sin chunks)`,
            ts: isoNow(),
          },
        ],
        retrieval: [
          ...memoryHits,
          {
            collection: 'files',
            pointId: primaryFileId,
            score: 1,
            excerpt: input.selectionText?.slice(0, 400) ?? '',
          },
        ],
        risks: [],
        confidence: 0.85,
      };
    }

    if (input.wordContext) {
      const fromAssistant = await this.assistant.retrieveAndReason({
        workspaceId: input.workspaceId,
        context: input.wordContext,
        runId: input.runId,
        caseId: input.caseId,
      });
      return {
        ...fromAssistant.explainability,
        retrieval: [...(fromAssistant.explainability.retrieval ?? []), ...memoryHits],
      };
    }

    return {
      intent: input.message.slice(0, 120),
      taskType: input.caseId ? 'case_assistant' : 'general_legal',
      reasoningSteps: [
        {
          id: createStepId('step'),
          label: 'Recuperación local',
          detail: 'Memoria vectorial del runtime',
          ts: isoNow(),
        },
      ],
      retrieval: memoryHits,
      risks: [],
      confidence: 0.75,
    };
  }

  mergeHits(...groups: RetrievalHit[][]): RetrievalHit[] {
    const map = new Map<string, RetrievalHit>();
    for (const group of groups) {
      for (const hit of group) {
        map.set(`${hit.collection}:${hit.pointId}`, hit);
      }
    }
    return Array.from(map.values()).sort((a, b) => b.score - a.score);
  }
}
