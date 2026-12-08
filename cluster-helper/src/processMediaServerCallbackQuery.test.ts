import {
    afterEach, expect, it, vi,
} from 'vitest';

import { processMediaServerCallbackQuery } from './processMediaServerCallbackQuery';
import { downloadProwlarrRelease } from './prowlarr';
import { createTorrentSearchSession } from './torrentSearchSessions';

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
    return { downloadProwlarrRelease: vi.fn() };
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

it('edits the download confirmation with separate Markdown blocks and list items', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-02T03:04:05Z'));
    const release = {
        indexer: 'Test tracker',
        infoUrl: 'https://tracker.example/forum?topic=1',
        leechers: 102,
        publishDate: '2025-12-30T12:00:00Z',
        seeders: 397,
        size: 50 * 1024 ** 3,
        title: 'Example [release]',
    };
    const sessionId = createTorrentSearchSession({
        query: 'Example',
        releases: [release],
    });
    const sentMessage = Response.json({
        ok: true,
        result: { message_id: 43 },
    });
    const editedMessage = Response.json({
        ok: true,
        result: true,
    });
    const answeredCallbackQuery = Response.json({
        ok: true,
        result: true,
    });
    const fetchTelegram = vi.fn<typeof fetch>()
        .mockResolvedValueOnce(sentMessage)
        .mockResolvedValueOnce(editedMessage)
        .mockResolvedValueOnce(answeredCallbackQuery);

    vi.stubGlobal('fetch', fetchTelegram);

    await processMediaServerCallbackQuery({
        callbackQuery: {
            id: 'test-callback',
            data: `torrent:download:${sessionId}:0`,
            from: {
                id: 1,
                is_bot: false,
                first_name: 'Example',
                username: 'example_user',
            },
            message: {
                message_id: 42,
                chat: {
                    id: 123,
                    type: 'supergroup',
                },
                date: 0,
            },
        },
    });

    expect(downloadProwlarrRelease).toHaveBeenCalledExactlyOnceWith(release);
    const edit = fetchTelegram.mock.calls.find(([url]) => String(url).endsWith('/editMessageText'));
    const body = edit?.[1]?.body;

    expect(body).toBeInstanceOf(FormData);
    const richMessage = (body as FormData).get('rich_message') as string;
    const confirmation = JSON.parse(richMessage) as unknown;
    const markdown = [
        '👀 **Запрос на загрузку файла получен**',
        '',
        '**Example \\[release\\]**',
        '',
        '- **Индексер:** Test tracker',
        '- **Размер:** 50 GB',
        '- **Сиды:** 397',
        '- **Личи:** 102',
        '- **Дата публикации:** 2025\\-12\\-30T12:00:00Z',
        '- **Кто:** Example @example\\_user',
        '- **Когда:** 2026\\-01\\-02T03:04:05\\.000Z',
        '',
        '[Страница раздачи](https://tracker.example/forum?topic=1)',
    ].join('\n');

    expect(confirmation).toEqual({ markdown });
});
