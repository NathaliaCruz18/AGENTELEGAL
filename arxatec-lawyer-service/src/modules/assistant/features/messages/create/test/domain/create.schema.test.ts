import { ACTOR_TYPE } from '../../../../../../../types';
import { CreateSchema } from '../../domain/create.schema';

const CONVERSATION_ID = '550e8400-e29b-41d4-a716-446655440000';
const FILE_ID = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';

describe('CreateSchema', () => {
  it('acepta payload mínimo legacy', () => {
    const parsed = CreateSchema.parse({
      conversation_id: CONVERSATION_ID,
      role: ACTOR_TYPE.LAWYER,
      content: 'Hola',
    });

    expect(parsed.content).toBe('Hola');
    expect(parsed.file_id).toBeUndefined();
    expect(parsed.existing_file_ids).toBeUndefined();
  });

  it('acepta file_id, selection_text y agent_mode y fusiona file_id en existing_file_ids', () => {
    const parsed = CreateSchema.parse({
      conversation_id: CONVERSATION_ID,
      role: ACTOR_TYPE.LAWYER,
      content: 'Corrige la cláusula',
      file_id: FILE_ID,
      selection_text: 'texto seleccionado',
      agent_mode: 'corrector',
    });

    expect(parsed.file_id).toBe(FILE_ID);
    expect(parsed.selection_text).toBe('texto seleccionado');
    expect(parsed.agent_mode).toBe('corrector');
    expect(parsed.existing_file_ids).toEqual([FILE_ID]);
  });

  it('deduplica file_id ya presente en existing_file_ids', () => {
    const parsed = CreateSchema.parse({
      conversation_id: CONVERSATION_ID,
      role: ACTOR_TYPE.LAWYER,
      content: 'Hola',
      existing_file_ids: [FILE_ID],
      file_id: FILE_ID,
    });

    expect(parsed.existing_file_ids).toEqual([FILE_ID]);
    expect(parsed.file_id).toBe(FILE_ID);
  });

  it('acepta paragraph_anchors JSON en modo RAG', () => {
    const parsed = CreateSchema.parse({
      conversation_id: CONVERSATION_ID,
      role: ACTOR_TYPE.LAWYER,
      content: 'Corrige',
      file_id: FILE_ID,
      paragraph_anchors: JSON.stringify([
        { rangeId: 'p-0', index: 0, text: 'Título', isHeading: true },
      ]),
    });

    expect(parsed.paragraph_anchors).toHaveLength(1);
    expect(parsed.paragraph_anchors?.[0]?.rangeId).toBe('p-0');
  });
});
