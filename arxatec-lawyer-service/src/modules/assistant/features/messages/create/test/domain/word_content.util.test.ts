import { ACTOR_TYPE } from '../../../../../../../types';
import {
  ARXATEC_WORD_CONTEXT_MARKER,
  extractUserMessageFromContent,
  prepareUserMessagePayloadForPersistence,
  stripWordContextFromContent,
} from '../../domain/word_content.util';
import type { CreatePayload } from '../../domain/create.payload';

jest.mock('../../../../../../../infrastructure/word_agent/feature_flags', () => ({
  isWordInlineContextEnabled: jest.fn(),
}));

import { isWordInlineContextEnabled } from '../../../../../../../infrastructure/word_agent/feature_flags';

const mockedInline = isWordInlineContextEnabled as jest.MockedFunction<
  typeof isWordInlineContextEnabled
>;

const basePayload: CreatePayload = {
  conversation_id: '550e8400-e29b-41d4-a716-446655440000',
  role: ACTOR_TYPE.LAWYER,
  content: 'Instrucción corta',
};

describe('word_content.util', () => {
  beforeEach(() => {
    mockedInline.mockReset();
  });

  it('extrae instrucción antes del marcador Word', () => {
    const content = `Corrige esto\n\n${ARXATEC_WORD_CONTEXT_MARKER}\n{"version":"1"}`;
    expect(extractUserMessageFromContent(content)).toBe('Corrige esto');
    expect(stripWordContextFromContent(content)).toBe('Corrige esto');
  });

  it('persiste content completo cuando inline está habilitado', () => {
    mockedInline.mockReturnValue(true);
    const bloated = `${basePayload.content}\n\n${ARXATEC_WORD_CONTEXT_MARKER}\n{}`;
    const prepared = prepareUserMessagePayloadForPersistence({
      ...basePayload,
      content: bloated,
    });
    expect(prepared.content).toBe(bloated);
  });

  it('elimina JSON embebido cuando WORD_INLINE_CONTEXT_ENABLED=false', () => {
    mockedInline.mockReturnValue(false);
    const bloated = `Solo instrucción\n\n${ARXATEC_WORD_CONTEXT_MARKER}\n{"plainText":"x".repeat(9999)}`;
    const prepared = prepareUserMessagePayloadForPersistence({
      ...basePayload,
      content: bloated,
    });
    expect(prepared.content).toBe('Solo instrucción');
  });

  it('elimina marker aunque inline=true si hay file_id RAG', () => {
    mockedInline.mockReturnValue(true);
    const bloated = `Instrucción\n\n${ARXATEC_WORD_CONTEXT_MARKER}\n{"version":"1"}`;
    const prepared = prepareUserMessagePayloadForPersistence({
      ...basePayload,
      content: bloated,
      file_id: '6ba7b810-9dad-11d1-80b4-00c04fd430c8',
    });
    expect(prepared.content).toBe('Instrucción');
  });
});
