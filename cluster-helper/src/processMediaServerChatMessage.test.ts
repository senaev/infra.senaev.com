import type { TelegramMessage } from 'senaev-utils/src/utils/TelegramApi/types';
import {
    afterEach, expect, it, vi,
} from 'vitest';

import { logger } from './logger';
import { createMediaServerHelperApi } from './mediaServerHelperApi';
import { processMediaServerChatMessage } from './processMediaServerChatMessage';
import { type ProwlarrSearchResult, searchProwlarr } from './prowlarr';

vi.mock('./env', () => {
    return { TG_TOKEN_SENAEV_COM_BOT: 'test-token' };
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
    vi.mocked(searchProwlarr).mockResolvedValue({
        type: 'finished',
        releases: [],
        hasUnavailableTrackers: false,
    });

    await processMediaServerChatMessage({
        mediaServerHelperApi: { sendTorrentFile: vi.fn() },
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

it.each([
    {
        helperStatus: 200,
        expectedMethods: [
            'setMessageReaction',
            'getFile',
            'example.torrent',
        ],
    },
    {
        helperStatus: 500,
        expectedMethods: [
            'setMessageReaction',
            'getFile',
            'example.torrent',
            'sendRichMessage',
        ],
    },
])('sends a torrent file once when media-server-helper answers $helperStatus', async ({ helperStatus, expectedMethods }) => {
    const fetchTelegram = vi.fn<typeof fetch>((url) => {
        const response = String(url).endsWith('/example.torrent')
            ? new Response('torrent')
            : Response.json({
                ok: true,
                result: {
                    message_id: 43,
                    file_path: 'documents/example.torrent',
                },
            });

        return Promise.resolve(response);
    });
    const helperResponse = new Response(null, { status: helperStatus });
    const fetchHelper = vi.fn().mockResolvedValue(helperResponse);

    vi.stubGlobal('fetch', fetchTelegram);

    await processMediaServerChatMessage({
        mediaServerHelperApi: createMediaServerHelperApi({ fetch: fetchHelper }),
        message: {
            message_id: 42,
            chat: {
                id: 123,
                type: 'supergroup',
            },
            date: 0,
            document: {
                file_id: 'file',
                file_name: 'Example.torrent',
            },
        } as TelegramMessage,
    });

    const expectedRequest = expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
            fileName: 'Example.torrent',
            contentBase64: Buffer.from('torrent').toString('base64'),
        }),
    });
    const methods = fetchTelegram.mock.calls.map(([url]) => String(url).split('/').at(-1));

    expect(fetchHelper).toHaveBeenCalledExactlyOnceWith('/torrent-files', expectedRequest);
    expect(methods).toEqual(expectedMethods);
});

it.each<{ expectedText: string; searchResult: ProwlarrSearchResult }>([
    {
        expectedText: 'Трекеры не ответили',
        searchResult: { type: 'timeout' },
    },
    {
        expectedText: 'часть трекеров сейчас недоступна',
        searchResult: {
            type: 'finished',
            releases: [],
            hasUnavailableTrackers: true,
        },
    },
    {
        expectedText: 'Ничего не найдено для',
        searchResult: {
            type: 'finished',
            releases: [],
            hasUnavailableTrackers: false,
        },
    },
])('ends the search message with [$expectedText]', async ({ expectedText, searchResult }) => {
    vi.useFakeTimers();
    const fetchTelegram = vi.fn<typeof fetch>(() => {
        const response = Response.json({
            ok: true,
            result: { message_id: 43 },
        });

        return Promise.resolve(response);
    });

    vi.stubGlobal('fetch', fetchTelegram);
    vi.mocked(searchProwlarr).mockResolvedValue(searchResult);

    await processMediaServerChatMessage({
        mediaServerHelperApi: { sendTorrentFile: vi.fn() },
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

    const { lastCall } = fetchTelegram.mock;
    const method = String(lastCall?.[0]).split('/').at(-1);
    const richMessage = (lastCall?.[1]?.body as FormData).get('rich_message');

    expect(method).toBe('editMessageText');
    expect(richMessage).toContain(expectedText);
});
