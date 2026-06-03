export type DocumentChunkMetadata = {
  paragraphIndex?: number;
  rangeId?: string;
  sectionTitle?: string;
  page?: number;
};

export type DocumentChunkResult = {
  chunkId: string;
  fileId: string;
  content: string;
  score: number;
  metadata?: DocumentChunkMetadata;
};

export interface DocumentRetrievalPort {
  searchDocumentChunks(input: {
    workspaceId: string;
    conversationId: string;
    fileId: string;
    query: string;
    selectionText?: string;
    limit?: number;
  }): Promise<DocumentChunkResult[]>;
}
