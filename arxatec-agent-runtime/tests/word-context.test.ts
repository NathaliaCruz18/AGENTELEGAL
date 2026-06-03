import { describe, expect, it } from 'vitest';

import {
  ParagraphAnchorSchema,
  WordDocumentContextSchema,
} from '../src/contracts/word-context';

describe('WordDocumentContextSchema Fase 5', () => {
  it('preserva paragraphAnchors y documentFileId', () => {
    const parsed = WordDocumentContextSchema.parse({
      version: '1',
      instruction: 'Corrige cláusula',
      documentFileId: '6ba7b810-9dad-11d1-80b4-00c04fd430c8',
      selectionText: 'texto seleccionado',
      paragraphAnchors: [
        { rangeId: 'p-0', index: 0, text: 'CONTRATO', isHeading: true },
        { rangeId: 'p-1', index: 1, text: 'Cláusula primera' },
      ],
    });

    expect(parsed.paragraphAnchors).toHaveLength(2);
    expect(parsed.documentFileId).toBe('6ba7b810-9dad-11d1-80b4-00c04fd430c8');
  });

  it('acepta payload legacy sin paragraphAnchors', () => {
    const parsed = WordDocumentContextSchema.parse({
      version: '1',
      instruction: 'Hola',
      plainText: 'Línea 1\nLínea 2',
    });

    expect(parsed.paragraphAnchors).toBeUndefined();
    expect(parsed.plainText).toContain('Línea 1');
  });

  it('rechaza anchors malformados', () => {
    expect(() =>
      WordDocumentContextSchema.parse({
        version: '1',
        instruction: 'Hola',
        paragraphAnchors: [{ rangeId: 'p-0', index: -1, text: 'x' }],
      }),
    ).toThrow();
  });

  it('valida ParagraphAnchorSchema', () => {
    const anchor = ParagraphAnchorSchema.parse({
      rangeId: 'p-3',
      index: 3,
      text: 'Párrafo',
    });
    expect(anchor.rangeId).toBe('p-3');
  });
});
