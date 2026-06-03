import {
  isUnifiedRuntimeWithFilesEnabled,
  mergePayloadWithConversationFileIds,
  resolveCanonicalExistingFileIds,
  resolveMessageAttachmentFileIds,
  resolveRuntimeFileIds,
} from '../../domain/message_file_ids.util';

jest.mock('../../../../../../../infrastructure/word_agent/feature_flags', () => ({
  isWordRuntimeWithFilesEnabled: jest.fn(),
}));

jest.mock('../../data/message.repository', () => ({
  getRecentConversationFileIds: jest.fn(),
}));

import { isWordRuntimeWithFilesEnabled } from '../../../../../../../infrastructure/word_agent/feature_flags';
import { getRecentConversationFileIds } from '../../data/message.repository';

const mockedFlag = isWordRuntimeWithFilesEnabled as jest.MockedFunction<
  typeof isWordRuntimeWithFilesEnabled
>;
const mockedRecent = getRecentConversationFileIds as jest.MockedFunction<
  typeof getRecentConversationFileIds
>;

const FILE_A = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';
const FILE_B = '6ba7b811-9dad-11d1-80b4-00c04fd430c8';

describe('message_file_ids.util Fase 4', () => {
  beforeEach(() => {
    mockedFlag.mockReset();
    mockedRecent.mockReset();
  });

  it('resolveCanonicalExistingFileIds fusiona file_id sin duplicados', () => {
    expect(
      resolveCanonicalExistingFileIds({
        existing_file_ids: [FILE_A],
        file_id: FILE_A,
      }),
    ).toEqual([FILE_A]);
  });

  it('resolveRuntimeFileIds devuelve todos los ids canónicos', () => {
    expect(
      resolveRuntimeFileIds({
        existing_file_ids: [FILE_A, FILE_B],
      }),
    ).toEqual([FILE_A, FILE_B]);
  });

  it('resolveMessageAttachmentFileIds excluye file_id Word si flag=false', () => {
    mockedFlag.mockReturnValue(false);
    expect(
      resolveMessageAttachmentFileIds({
        existing_file_ids: [FILE_A, FILE_B],
        file_id: FILE_A,
      }),
    ).toEqual([FILE_B]);
  });

  it('resolveMessageAttachmentFileIds no excluye cuando file_id solo fue inferido por merge', () => {
    mockedFlag.mockReturnValue(false);
    expect(
      resolveMessageAttachmentFileIds(
        {
          existing_file_ids: [FILE_A],
          file_id: FILE_A,
        },
        {
          existing_file_ids: [FILE_A],
        },
      ),
    ).toEqual([FILE_A]);
  });

  it('resolveMessageAttachmentFileIds devuelve vacío para referencia Word file_id única', () => {
    mockedFlag.mockReturnValue(false);
    expect(
      resolveMessageAttachmentFileIds(
        {
          existing_file_ids: [FILE_A],
          file_id: FILE_A,
        },
        {
          existing_file_ids: [FILE_A],
          file_id: FILE_A,
        },
      ),
    ).toEqual([]);
  });

  it('mergePayloadWithConversationFileIds reutiliza ids de conversación', async () => {
    mockedRecent.mockResolvedValue([FILE_B]);
    const merged = await mergePayloadWithConversationFileIds(
      {
        conversation_id: 'conv-1',
        role: 'lawyer',
        content: 'hazlo formal',
      },
      'ws-1',
    );
    expect(merged.existing_file_ids).toEqual([FILE_B]);
    expect(merged.file_id).toBe(FILE_B);
  });
});
