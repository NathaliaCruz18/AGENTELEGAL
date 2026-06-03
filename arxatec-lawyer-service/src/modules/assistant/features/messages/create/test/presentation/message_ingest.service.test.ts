import { axiosAssistantInstance } from '../../../../../../../interceptors';
import { ACTOR_TYPE } from '../../../../../../../types';
import type { CreatePayload } from '../../domain/create.payload';
import { ARXATEC_WORD_CONTEXT_MARKER } from '../../domain/word_content.util';
import {
    createAssistantMessage,
    createAssistantMessageReferences,
} from '../../data/message.repository';
import { markConversationNotDraft } from '../../data/conversation.repository';
import { saveMessageAssistant, saveMessageUser } from '../../presentation/message_ingest.service';

jest.mock('../../../../../../../infrastructure/word_agent/feature_flags', () => ({
    isWordInlineContextEnabled: jest.fn(),
}));

import { isWordInlineContextEnabled } from '../../../../../../../infrastructure/word_agent/feature_flags';

const mockedInline = isWordInlineContextEnabled as jest.MockedFunction<
    typeof isWordInlineContextEnabled
>;

jest.mock('../../../../../../../interceptors', () => ({
    axiosAssistantInstance: {
        post: jest.fn(),
    },
}));

jest.mock('../../data/conversation.repository', () => ({
    markConversationNotDraft: jest.fn(),
}));

jest.mock('../../data/message.repository', () => ({
    createAssistantMessage: jest.fn(),
    createAssistantMessageReferences: jest.fn(),
}));

const mockedAxiosPost = axiosAssistantInstance.post as jest.MockedFunction<
    typeof axiosAssistantInstance.post
>;

const mockedMarkConversationNotDraft = markConversationNotDraft as jest.MockedFunction<
    typeof markConversationNotDraft
>;

const mockedCreateAssistantMessage = createAssistantMessage as jest.MockedFunction<
    typeof createAssistantMessage
>;

const mockedCreateAssistantMessageReferences =
    createAssistantMessageReferences as jest.MockedFunction<typeof createAssistantMessageReferences>;

const CONVERSATION_ID = '550e8400-e29b-41d4-a716-446655440000';
const WORKSPACE_ID = 'workspace-1';

describe('message_ingest.service', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    describe('saveMessageUser', () => {
        beforeEach(() => {
            mockedInline.mockReturnValue(true);
        });

        it('crea mensaje de usuario y marca conversación como no draft', async () => {
            const payload: CreatePayload = {
                conversation_id: CONVERSATION_ID,
                role: ACTOR_TYPE.LAWYER,
                content: 'Hola',
            };

            mockedCreateAssistantMessage.mockResolvedValue({
                id: 'message-1',
                conversation_id: CONVERSATION_ID,
                role: ACTOR_TYPE.LAWYER,
                content: 'Hola',
                created_at: new Date('2026-01-01T10:00:00.000Z'),
            } as Awaited<ReturnType<typeof createAssistantMessage>>);

            mockedMarkConversationNotDraft.mockResolvedValue(undefined);

            await saveMessageUser(payload, WORKSPACE_ID);

            expect(mockedCreateAssistantMessage).toHaveBeenCalledWith(payload);
            expect(mockedMarkConversationNotDraft).toHaveBeenCalledWith(CONVERSATION_ID);
        });

        it('persiste solo instrucción si WORD_INLINE_CONTEXT_ENABLED=false', async () => {
            mockedInline.mockReturnValue(false);
            const bloated = `Instrucción\n\n${ARXATEC_WORD_CONTEXT_MARKER}\n{"version":"1"}`;
            const payload: CreatePayload = {
                conversation_id: CONVERSATION_ID,
                role: ACTOR_TYPE.LAWYER,
                content: bloated,
            };

            mockedCreateAssistantMessage.mockResolvedValue({
                id: 'message-1',
            } as Awaited<ReturnType<typeof createAssistantMessage>>);
            mockedMarkConversationNotDraft.mockResolvedValue(undefined);

            await saveMessageUser(payload, WORKSPACE_ID);

            expect(mockedCreateAssistantMessage).toHaveBeenCalledWith({
                ...payload,
                content: 'Instrucción',
            });
        });
    });

    describe('saveMessageAssistant', () => {
        it('crea mensaje assistant, guarda referencias e ingesta en assistant', async () => {
            mockedCreateAssistantMessage.mockResolvedValue({
                id: 'message-assistant-1',
                conversation_id: CONVERSATION_ID,
                role: ACTOR_TYPE.ASSISTANT,
                content: 'Respuesta',
                created_at: new Date('2026-01-01T11:00:00.000Z'),
            } as Awaited<ReturnType<typeof createAssistantMessage>>);

            mockedCreateAssistantMessageReferences.mockResolvedValue(undefined);
            mockedAxiosPost.mockResolvedValue({ data: {} });

            const references = [
                {
                    file_key: 'legal/doc.pdf',
                    title_reference: 'Código Civil',
                },
            ];

            await saveMessageAssistant(
                CONVERSATION_ID,
                'case-1',
                'Respuesta',
                WORKSPACE_ID,
                references,
            );

            expect(mockedCreateAssistantMessage).toHaveBeenCalledWith({
                conversation_id: CONVERSATION_ID,
                case_id: 'case-1',
                role: ACTOR_TYPE.ASSISTANT,
                content: 'Respuesta',
            });

            expect(mockedCreateAssistantMessageReferences).toHaveBeenCalledWith(
                'message-assistant-1',
                references,
            );
        });

        it('no guarda referencias si no se envían', async () => {
            mockedCreateAssistantMessage.mockResolvedValue({
                id: 'message-assistant-1',
                conversation_id: CONVERSATION_ID,
                role: ACTOR_TYPE.ASSISTANT,
                content: 'Respuesta',
                created_at: new Date('2026-01-01T11:00:00.000Z'),
            } as Awaited<ReturnType<typeof createAssistantMessage>>);

            mockedAxiosPost.mockResolvedValue({ data: {} });

            await saveMessageAssistant(CONVERSATION_ID, undefined, 'Respuesta', WORKSPACE_ID);

            expect(mockedCreateAssistantMessage).toHaveBeenCalledWith({
                conversation_id: CONVERSATION_ID,
                case_id: undefined,
                role: ACTOR_TYPE.ASSISTANT,
                content: 'Respuesta',
            });

            expect(mockedCreateAssistantMessageReferences).not.toHaveBeenCalled();
        });
    });
});