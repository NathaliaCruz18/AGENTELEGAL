import {
  parseAssistantUsageEvent,
  recordRuntimeUsageMetas,
} from '../../presentation/assistant_usage.util';
import { AI_ACTION, AI_PROVIDER } from '../../../../../../../types';

jest.mock('../../../../../../../utils', () => ({
  recordAiUsage: jest.fn(),
}));

import { recordAiUsage } from '../../../../../../../utils';

const mockedRecord = recordAiUsage as jest.MockedFunction<typeof recordAiUsage>;

describe('assistant_usage.util', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('parseAssistantUsageEvent acepta payload usage válido', () => {
    const raw = JSON.stringify({
      action: AI_ACTION.CHAT,
      provider: AI_PROVIDER.GROQ,
      model: 'llama',
      input_tokens: 10,
      output_tokens: 5,
    });
    const parsed = parseAssistantUsageEvent(raw, 0);
    expect(parsed?.total_tokens).toBe(15);
    expect(parsed?.sequence).toBe(0);
  });

  it('recordRuntimeUsageMetas persiste cada evento con idempotency', async () => {
    mockedRecord.mockResolvedValue(undefined);
    const raw = JSON.stringify({
      action: AI_ACTION.CHAT,
      provider: AI_PROVIDER.GROQ,
      model: 'llama',
      input_tokens: 100,
      output_tokens: 50,
    });
    const usage = parseAssistantUsageEvent(raw, 0);
    expect(usage).not.toBeNull();

    await recordRuntimeUsageMetas({
      workspaceId: 'ws-1',
      userId: 'user-1',
      plan: {
        id: 'p1',
        code: 'basic',
        name: 'Basic',
        active: true,
        max_users: 1,
        cases_limit: 2,
        storage_limit: BigInt(1024),
        credits_limit: 100,
        word_addin: true,
        provider_product_id: 'x',
        subscription_status: 'active',
        current_period_end: new Date(),
        cancel_at_period_end: false,
      },
      conversationId: 'conv-1',
      assistantMessageId: 'msg-asst-1',
      usageMetas: [usage!],
    });

    expect(mockedRecord).toHaveBeenCalledTimes(1);
    expect(mockedRecord.mock.calls[0]?.[0]).toMatchObject({
      workspace_id: 'ws-1',
      reference_id: 'msg-asst-1',
      total_tokens: 150,
    });
  });
});
