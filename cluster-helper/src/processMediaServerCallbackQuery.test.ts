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

const release = {
    indexer: 'Test tracker',
    infoUrl: 'https://tracker.example/forum?topic=1',
    leechers: 102,
    publishDate: '2025-12-30T12:00:00Z',
    seeders: 397,
    size: 50 * 1024 ** 3,
    title: 'Example [release]',
};

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.mocked(downloadProwlarrRelease).mockReset();
});

function stubTelegram({ answerCallbackQueryStatus }: { answerCallbackQueryStatus: number }) {
    const fetchTelegram = vi.fn<typeof fetch>((url) => {
        const method = String(url).split('/').at(-1);

        if (method === 'answerCallbackQuery' && answerCallbackQueryStatus !== 200) {
            const rejection = Response.json({
                ok: false,
                error_code: answerCallbackQueryStatus,
                description: 'Bad Request: query is too old',
            }, { status: answerCallbackQueryStatus });

            return Promise.resolve(rejection);
        }

        const sent = Response.json({
            ok: true,
            result: method === 'answerCallbackQuery' || method === 'editMessageText'
                ? true
                : { message_id: 43 },
        });

        return Promise.resolve(sent);
    });

    vi.stubGlobal('fetch', fetchTelegram);

    return fetchTelegram;
}

function getTelegramMethods(fetchTelegram: ReturnType<typeof stubTelegram>): string[] {
    return fetchTelegram.mock.calls.map(([url]) => String(url).split('/').at(-1) ?? '');
}

function getEditedMarkdowns(fetchTelegram: ReturnType<typeof stubTelegram>): unknown[] {
    return fetchTelegram.mock.calls
        .filter(([url]) => String(url).endsWith('/editMessageText'))
        .map((call) => {
            const init = call[1];

            const richMessage = (init?.body as FormData).get('rich_message') as string;

            return (JSON.parse(richMessage) as { markdown: unknown }).markdown;
        });
}

function processDownloadPress() {
    const sessionId = createTorrentSearchSession({
        query: 'Example',
        releases: [release],
    });

    return processMediaServerCallbackQuery({
        workspaceName: 'first',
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
}

it('answers the button press before handing the release to Prowlarr', async () => {
    const fetchTelegram = stubTelegram({ answerCallbackQueryStatus: 200 });
    let methodsWhenProwlarrCalled: string[] = [];

    vi.mocked(downloadProwlarrRelease).mockImplementation(() => {
        methodsWhenProwlarrCalled = getTelegramMethods(fetchTelegram);

        return Promise.resolve();
    });

    await processDownloadPress();

    const answers = getTelegramMethods(fetchTelegram).filter((method) => method === 'answerCallbackQuery');

    expect(methodsWhenProwlarrCalled).toContain('answerCallbackQuery');
    expect(answers).toHaveLength(1);
});

it('keeps the download confirmation when Telegram rejects the answer to the button press', async () => {
    const fetchTelegram = stubTelegram({ answerCallbackQueryStatus: 400 });

    await processDownloadPress();

    const editedMarkdowns = getEditedMarkdowns(fetchTelegram);
    const answers = getTelegramMethods(fetchTelegram).filter((method) => method === 'answerCallbackQuery');

    expect(editedMarkdowns).toHaveLength(1);
    expect(editedMarkdowns[0]).toContain('Запрос на загрузку файла получен');
    expect(answers).toHaveLength(1);
});

it('edits the download confirmation with separate Markdown blocks and list items', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-02T03:04:05Z'));
    const fetchTelegram = stubTelegram({ answerCallbackQueryStatus: 200 });

    await processDownloadPress();

    expect(downloadProwlarrRelease).toHaveBeenCalledExactlyOnceWith(release, 'first');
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
