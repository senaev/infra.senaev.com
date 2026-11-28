import {
    beforeEach, describe, expect, it, vi,
} from 'vitest';
import { answerTelegramCallbackQuery } from 'senaev-utils/src/utils/TelegramApi/answerTelegramCallbackQuery';

import type { NodeCommandRequests } from './nodeCommandRequests';
import { processNodeShellCallbackQuery } from './processNodeShellCallbackQuery';

vi.mock('../env', () => {
    return {
        TG_SENAEV_COM_BOT_DIRECT_MESSAGE_WITH_OWNER_CHAT_ID: '1001',
        TG_TOKEN_SENAEV_COM_BOT: 'token',
    };
});
vi.mock('senaev-utils/src/utils/TelegramApi/answerTelegramCallbackQuery', () => {
    return { answerTelegramCallbackQuery: vi.fn(() => Promise.resolve()) };
});

const decide = vi.fn<NodeCommandRequests['decide']>(() => '✅ Approved');

function press(fromId: number, data: string) {
    return processNodeShellCallbackQuery({
        callbackQuery: {
            id: 'q1',
            data,
            from: {
                id: fromId,
                is_bot: false,
                first_name: 'Andrei',
                username: 'andrei',
            },
        },
        requests: { decide },
    });
}

beforeEach(() => {
    decide.mockClear();
    vi.mocked(answerTelegramCallbackQuery).mockClear();
});

describe('processNodeShellCallbackQuery', () => {
    it('passes the decision of the owner and shows its notice', async () => {
        await press(1001, 'node-shell:approve:r1');

        expect(decide).toHaveBeenCalledWith('r1', 'approve');
        expect(answerTelegramCallbackQuery).toHaveBeenCalledWith({
            token: 'token',
            callbackQueryId: 'q1',
            text: '✅ Approved',
        });
    });

    it('lets nobody else decide', async () => {
        await press(2002, 'node-shell:approve:r1');

        expect(decide).not.toHaveBeenCalled();
        expect(answerTelegramCallbackQuery).toHaveBeenCalledWith(expect.objectContaining({ text: 'Only the owner can decide' }));
    });

    it('decides nothing for another button', async () => {
        await press(1001, 'node-shell:delete:r1');

        expect(decide).not.toHaveBeenCalled();
        expect(answerTelegramCallbackQuery).toHaveBeenCalledWith(expect.objectContaining({ text: 'Unknown button' }));
    });
});
