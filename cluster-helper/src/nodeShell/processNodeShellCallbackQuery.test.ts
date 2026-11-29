import {
    beforeEach, describe, expect, it, vi,
} from 'vitest';
import { answerTelegramCallbackQuery } from 'senaev-utils/src/utils/TelegramApi/answerTelegramCallbackQuery';

import { processNodeShellCallbackQuery } from './processNodeShellCallbackQuery';

vi.mock('../env', () => {
    return { TG_TOKEN_SENAEV_COM_BOT: 'token' };
});
vi.mock('../logger', () => {
    return { logger: { warn: vi.fn() } };
});
vi.mock('senaev-utils/src/utils/TelegramApi/answerTelegramCallbackQuery', () => {
    return {
        answerTelegramCallbackQuery: vi.fn(() => {
            return Promise.resolve();
        }),
    };
});

const answer = vi.mocked(answerTelegramCallbackQuery);

beforeEach(() => {
    answer.mockClear();
});

describe('processNodeShellCallbackQuery', () => {
    it('returns the decision after acknowledging the button press', async () => {
        const acknowledgment = Promise.withResolvers<void>();

        answer.mockReturnValueOnce(acknowledgment.promise);
        const result = processNodeShellCallbackQuery({
            id: 'q1',
            data: 'node-shell:approve:r1',
        });

        expect(answer).toHaveBeenCalledWith({
            token: 'token',
            callbackQueryId: 'q1',
        });
        const beforeAcknowledgment = await Promise.race([
            result,
            Promise.resolve('waiting'),
        ]);

        expect(beforeAcknowledgment).toBe('waiting');

        acknowledgment.resolve();
        await expect(result).resolves.toEqual({
            requestId: 'r1',
            decision: 'approve',
        });
    });

    it('returns the decision if Telegram fails to acknowledge the button press', async () => {
        answer.mockRejectedValueOnce(new Error('Telegram unavailable'));

        const decision = await processNodeShellCallbackQuery({
            id: 'q1',
            data: 'node-shell:reject:r1',
        });

        expect(decision).toEqual({
            requestId: 'r1',
            decision: 'reject',
        });
    });

    it('shows a notice and returns no decision for another button', async () => {
        const decision = await processNodeShellCallbackQuery({
            id: 'q1',
            data: 'node-shell:delete:r1',
        });

        expect(decision).toBeUndefined();
        expect(answer).toHaveBeenCalledWith({
            token: 'token',
            callbackQueryId: 'q1',
            text: 'Unknown button',
        });
    });
});
