import type { Response } from 'express';

import { sseEvent } from '../../../../../../../utils';
import { executeAgentTurnWithRuntime } from '../../../../../../../infrastructure/agent_runtime';
import { streamAgentRuntimeTurn } from '../../presentation/stream_agent_runtime.service';
import { saveMessageAssistant } from '../../presentation/message_ingest.service';
import { recordRuntimeUsageMetas } from '../../presentation/assistant_usage.util';
import { ACTOR_TYPE } from '../../../../../../../types';
import type { CreatePayload } from '../../domain/create.payload';
import { ARXATEC_WORD_CONTEXT_MARKER } from '../../domain/word_content.util';

jest.mock('../../../../../../../utils', () => ({
  sseEvent: jest.fn((event: string, data: string) => `sse:${event}:${data}\n\n`),
}));

jest.mock('../../../../../../../infrastructure/agent_runtime', () => ({
  executeAgentTurnWithRuntime: jest.fn(),
}));

jest.mock('../../../../../../../infrastructure/word_agent/feature_flags', () => ({
  isWordRuntimeWithFilesEnabled: jest.fn(),
  isWordInlineContextEnabled: jest.fn(),
}));

jest.mock('../../presentation/message_ingest.service', () => ({
  saveMessageAssistant: jest.fn(),
}));

jest.mock('../../presentation/assistant_usage.util', () => ({
  recordRuntimeUsageMetas: jest.fn(),
}));

import {
  isWordInlineContextEnabled,
  isWordRuntimeWithFilesEnabled,
} from '../../../../../../../infrastructure/word_agent/feature_flags';

const mockedSseEvent = sseEvent as jest.MockedFunction<typeof sseEvent>;
const mockedExecute = executeAgentTurnWithRuntime as jest.MockedFunction<
  typeof executeAgentTurnWithRuntime
>;
const mockedSaveAssistant = saveMessageAssistant as jest.MockedFunction<
  typeof saveMessageAssistant
>;
const mockedRecordUsage = recordRuntimeUsageMetas as jest.MockedFunction<
  typeof recordRuntimeUsageMetas
>;
const mockedRuntimeWithFiles = isWordRuntimeWithFilesEnabled as jest.MockedFunction<
  typeof isWordRuntimeWithFilesEnabled
>;
const mockedInlineContext = isWordInlineContextEnabled as jest.MockedFunction<
  typeof isWordInlineContextEnabled
>;

function createMockResponse(): Response {
  return {
    headersSent: false,
    writableEnded: false,
    setHeader: jest.fn(),
    flushHeaders: jest.fn(),
    write: jest.fn(),
  } as unknown as Response;
}

describe('streamAgentRuntimeTurn', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedRuntimeWithFiles.mockReturnValue(false);
    mockedInlineContext.mockReturnValue(true);
    mockedExecute.mockResolvedValue({
      runId: 'run-1',
      finalMessage: 'respuesta',
      completed: true,
    });
    mockedSaveAssistant.mockResolvedValue({ id: 'msg-1' } as never);
  });

  it('escribe eventos SSE con res.write(sseEvent(...))', async () => {
    const res = createMockResponse();

    mockedExecute.mockImplementation(async (_input, onSse) => {
      await onSse({ event: 'status', data: 'ok' });
      return { runId: 'run-1', finalMessage: '', completed: true };
    });

    const payload: CreatePayload = {
      conversation_id: '550e8400-e29b-41d4-a716-446655440000',
      role: ACTOR_TYPE.LAWYER,
      content: 'Hola',
    };

    await streamAgentRuntimeTurn(payload, 'user-1', 'ws-1', res);

    expect(mockedSseEvent).toHaveBeenCalledWith('status', 'ok');
    expect(res.write).toHaveBeenCalledWith('sse:status:ok\n\n');
  });

  it('registra usage metering cuando el runtime emite evento usage', async () => {
    const res = createMockResponse();
    const plan = {
      id: 'plan-1',
      code: 'basic' as const,
      name: 'Basic',
      active: true,
      max_users: 1,
      cases_limit: 2,
      storage_limit: BigInt(1024),
      credits_limit: 10,
      word_addin: false,
      provider_product_id: 'x',
      subscription_status: 'active' as const,
      current_period_end: new Date(),
      cancel_at_period_end: false,
    };

    mockedExecute.mockImplementation(async (_input, onSse) => {
      await onSse({
        event: 'usage',
        data: JSON.stringify({
          action: 'chat',
          provider: 'groq',
          model: 'llama',
          input_tokens: 10,
          output_tokens: 5,
        }),
      });
      return { runId: 'run-1', finalMessage: 'respuesta', completed: true };
    });

    await streamAgentRuntimeTurn(
      {
        conversation_id: '550e8400-e29b-41d4-a716-446655440000',
        role: ACTOR_TYPE.LAWYER,
        content: 'Hola',
      },
      'user-1',
      'ws-1',
      res,
      plan,
    );

    expect(mockedRecordUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: 'ws-1',
        userId: 'user-1',
        assistantMessageId: 'msg-1',
      }),
    );
  });

  it('pasa existingFileIds al runtime en modo RAG aunque WORD_RUNTIME_WITH_FILES=false', async () => {
    const res = createMockResponse();
    const fileId = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';

    const payload: CreatePayload = {
      conversation_id: '550e8400-e29b-41d4-a716-446655440000',
      role: ACTOR_TYPE.LAWYER,
      content: 'Corrige',
      file_id: fileId,
      existing_file_ids: [fileId],
      selection_text: 'cláusula 3',
    };

    await streamAgentRuntimeTurn(payload, 'user-1', 'ws-1', res);

    expect(mockedExecute).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'Corrige',
        existingFileIds: [fileId],
        wordContext: expect.objectContaining({
          instruction: 'Corrige',
          selectionText: 'cláusula 3',
        }),
      }),
      expect.any(Function),
    );
  });

  it('pasa existingFileIds al runtime si WORD_RUNTIME_WITH_FILES=true', async () => {
    mockedRuntimeWithFiles.mockReturnValue(true);
    const res = createMockResponse();
    const fileId = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';

    const payload: CreatePayload = {
      conversation_id: '550e8400-e29b-41d4-a716-446655440000',
      role: ACTOR_TYPE.LAWYER,
      content: 'Corrige',
      file_id: fileId,
      existing_file_ids: [fileId],
    };

    await streamAgentRuntimeTurn(payload, 'user-1', 'ws-1', res);

    expect(mockedExecute).toHaveBeenCalledWith(
      expect.objectContaining({
        existingFileIds: [fileId],
      }),
      expect.any(Function),
    );
  });

  it('extrae userMessage sin el bloque Word en el turno runtime', async () => {
    const res = createMockResponse();
    const payload: CreatePayload = {
      conversation_id: '550e8400-e29b-41d4-a716-446655440000',
      role: ACTOR_TYPE.LAWYER,
      content: `Instrucción\n\n${ARXATEC_WORD_CONTEXT_MARKER}\n{"version":"1","instruction":"x"}`,
    };

    await streamAgentRuntimeTurn(payload, 'user-1', 'ws-1', res);

    expect(mockedExecute).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Instrucción' }),
      expect.any(Function),
    );
  });
});
