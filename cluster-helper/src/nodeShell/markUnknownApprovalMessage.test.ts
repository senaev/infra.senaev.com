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
    chat: {
        id: 42,
        type: 'private',
    },
    text: 'Command for hetzner',
} as const;

beforeEach(() => {
    vi.clearAllMocks();
});

describe('markUnknownApprovalMessage', () => {
    it('keeps the text, removes the buttons and adds the unknown request outcome', async () => {
        await markUnknownApprovalMessage(MESSAGE);

        expect(edit).toHaveBeenCalledWith({
            chatId: '42',
            messageId: 7,
            text: expect.stringMatching(/^Command for hetzner[\s\S]*👻 Unknown request: .*Nothing ran/u),
            replyMarkup: { inline_keyboard: [] },
            token: 'token',
        });
    });

    it('logs and does nothing when Telegram sent no message', async () => {
        await markUnknownApprovalMessage(undefined);

        expect(edit).not.toHaveBeenCalled();
        expect(logger.warn).toHaveBeenCalled();
    });

    it('logs a failed edit instead of throwing', async () => {
        edit.mockRejectedValueOnce(new Error('Bad Request'));

        await markUnknownApprovalMessage(MESSAGE);

        expect(logger.error).toHaveBeenCalled();
    });
});
