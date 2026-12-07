import {
    afterEach, expect, it, vi,
} from 'vitest';

import { logger } from './logger';
import { processMediaServerChatMessage } from './processMediaServerChatMessage';
import { searchProwlarr } from './prowlarr';

vi.mock('./env', () => {
    return {
        TG_MEDIA_SERVER_CHAT_ID: '123',
        TG_TOKEN_SENAEV_COM_BOT: 'test-token',
    };
});

vi.mock('./logger', () => {
    return {
        logger: {
            info: vi.fn(),
            warn: vi.fn(),
            error: vi.fn(),
        },
    };
});

vi.mock('./prowlarr', () => {
    return { searchProwlarr: vi.fn() };
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

it('searches and sends results when the Telegram reaction connection resets', async () => {
    vi.useFakeTimers();
    const sentMessage = Response.json({
        ok: true,
        result: { message_id: 43 },
    });
    const editedMessage = Response.json({
        ok: true,
        result: true,
    });
    const fetchTelegram = vi.fn<typeof fetch>()
        .mockRejectedValueOnce(new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } }))
        .mockResolvedValueOnce(sentMessage)
        .mockResolvedValueOnce(editedMessage);

    vi.stubGlobal('fetch', fetchTelegram);
    vi.mocked(searchProwlarr).mockResolvedValue([]);

    await processMediaServerChatMessage({
        message: {
            message_id: 42,
            chat: {
                id: 123,
                type: 'supergroup',
            },
            date: 0,
            text: 'Example query',
        },
    });

    expect(searchProwlarr).toHaveBeenCalledExactlyOnceWith('Example query');
    const methods = fetchTelegram.mock.calls.map(([url]) => String(url).split('/').at(-1));

    expect(methods).toEqual([
        'setMessageReaction',
        'sendRichMessage',
        'editMessageText',
    ]);
    expect(logger.warn).toHaveBeenCalledWith(
        {
            messageId: 42,
            code: 'ECONNRESET',
        },
        '⚠️ Failed to react to media server message'
    );
});
