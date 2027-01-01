import {
    beforeEach, describe, expect, it, vi,
} from 'vitest';
import { editTelegramMessage } from 'senaev-utils/src/utils/TelegramApi/editTelegramMessage';

import { logger } from '../logger';

import { markUnknownApprovalMessage } from './markUnknownApprovalMessage';

vi.mock('../env', () => {
    return { TG_TOKEN_SENAEV_COM_BOT: 'token' };
});
vi.mock('../logger', () => {
    return {
        logger: {
            warn: vi.fn(),
            error: vi.fn(),
        },
    };
});
vi.mock('senaev-utils/src/utils/TelegramApi/editTelegramMessage', () => {
    return { editTelegramMessage: vi.fn(() => Promise.resolve()) };
});

const edit = vi.mocked(editTelegramMessage);

const MESSAGE = {
    message_id: 7,
    text: 'Command for hetzner',
};

beforeEach(() => {
    vi.clearAllMocks();
});

describe('markUnknownApprovalMessage', () => {
    it('keeps the text, removes the buttons and adds the unknown request outcome', async () => {
        await markUnknownApprovalMessage({
            chatId: '42',
            message: MESSAGE,
        });

        expect(edit).toHaveBeenCalledWith({
            chatId: '42',
            messageId: 7,
            text: expect.stringMatching(/^Command for hetzner[\s\S]*👻 Unknown request: .*check on the node whether it ran/u),
            replyMarkup: { inline_keyboard: [] },
            token: 'token',
        });
    });

    it.each([
        [
            'no message_id',
            { text: 'Command' },
        ],
        [
            'a text that is not a string',
            {
                message_id: 7,
                text: 42,
            },
        ],
    ])('logs and edits nothing for a message with %s', async (_name, message) => {
        await markUnknownApprovalMessage({
            chatId: '42',
            message,
        });

        expect(edit).not.toHaveBeenCalled();
        expect(logger.warn).toHaveBeenCalled();
    });

    it('logs a failed edit instead of throwing', async () => {
        edit.mockRejectedValueOnce(new Error('Bad Request'));

        await markUnknownApprovalMessage({
            chatId: '42',
            message: MESSAGE,
        });

        expect(logger.error).toHaveBeenCalled();
    });
});
