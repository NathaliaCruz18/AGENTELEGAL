import { describe, expect, it } from 'vitest';

import {
  generateLegalPatchPlan,
  resolveParagraphAnchors,
} from '../src/patch-engine/patch-generator';

describe('patch-generator Fase 5', () => {
  it('prioriza paragraphAnchors reales sobre plainText', () => {
    const anchors = resolveParagraphAnchors({
      version: '1',
      instruction: 'Adapta a legislación chilena',
      plainText: 'Línea fallback\nOtra línea',
      paragraphAnchors: [
        { rangeId: 'p-5', index: 5, text: 'Modelo general de contrato laboral' },
      ],
    });

    expect(anchors).toHaveLength(1);
    expect(anchors[0]?.index).toBe(5);
    expect(anchors[0]?.rangeId).toBe('p-5');
  });

  it('fallback legacy plainText cuando no hay anchors', () => {
    const anchors = resolveParagraphAnchors({
      version: '1',
      instruction: 'Hola',
      plainText: 'Primera línea\nSegunda línea',
    });

    expect(anchors).toHaveLength(2);
    expect(anchors[0]?.rangeId).toBe('p-0');
  });

  it('preserva rangeId y paragraphIndex en patches', () => {
    const plan = generateLegalPatchPlan({
      instruction: 'Adapta este contrato a la legislación chilena',
      wordContext: {
        version: '1',
        instruction: 'Adapta',
        paragraphAnchors: [
          {
            rangeId: 'p-2',
            index: 2,
            text: 'Modelo general de contrato laboral',
          },
        ],
      },
      jurisdiction: 'CL',
    });

    expect(plan.cards.length).toBeGreaterThan(0);
    const card = plan.cards[0];
    expect(card?.rangeId).toBe('p-2');
    expect(card?.paragraphIndex).toBe(2);
  });
});
