import { z } from 'zod';

export const TrackedChangeSummarySchema = z.object({
  id: z.string().optional(),
  author: z.string().optional(),
  changeType: z.string().optional(),
  textPreview: z.string().optional(),
});

export const CommentSummarySchema = z.object({
  id: z.string().optional(),
  author: z.string().optional(),
  text: z.string(),
  date: z.string().optional(),
});

export const ParagraphAnchorSchema = z.object({
  rangeId: z.string(),
  index: z.number().int().nonnegative(),
  text: z.string(),
  isHeading: z.boolean().optional(),
});

export type ParagraphAnchor = z.infer<typeof ParagraphAnchorSchema>;

export const WordDocumentContextSchema = z.object({
  version: z.literal('1'),
  instruction: z.string().min(1),
  plainText: z.string().optional(),
  selectionText: z.string().optional(),
  /** Alias del documento Word indexado (`file_id` del upload RAG). */
  documentFileId: z.string().uuid().optional(),
  paragraphAnchors: z.array(ParagraphAnchorSchema).max(300).optional(),
  ooxmlSnippet: z.string().optional(),
  headings: z.array(z.string()).optional(),
  comments: z.array(CommentSummarySchema).optional(),
  trackedChanges: z.array(TrackedChangeSummarySchema).optional(),
  locale: z.string().optional(),
});

export type WordDocumentContext = z.infer<typeof WordDocumentContextSchema>;
