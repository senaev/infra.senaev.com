import { formatBytes } from 'senaev-utils/src/types/Bytes/formatBytes/formatBytes';
import {
    assertUnsignedInteger,
    isUnsignedInteger,
} from 'senaev-utils/src/types/Number/UnsignedInteger';
import { isObjectOrArray } from 'senaev-utils/src/types/Object/Object';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { callTelegramApi } from 'senaev-utils/src/utils/TelegramApi/callTelegramApi';
import { createTelegramRichMessage } from 'senaev-utils/src/utils/TelegramApi/createTelegramRichMessage';
import { TelegramMessage, TelegramUser } from 'senaev-utils/src/utils/TelegramApi/types';
import {
    escapeTelegramMarkdown,
    telegramBold,
    telegramLink,
} from 'senaev-utils/src/utils/TelegramApi/formatTelegramMarkdown/formatTelegramMarkdown';
import { type TelegramProgressMessage } from 'senaev-utils/src/utils/TelegramApi/startTelegramProgressMessage';

import { TG_TOKEN_SENAEV_COM_BOT } from './env';
import { logger } from './logger';
import { downloadProwlarrRelease, ProwlarrRelease } from './prowlarr';
import { startTelegramMarkdownProgressMessage } from './telegramMarkdownMessages';
import {
    editTelegramMessageWithTorrentSearchView,
    getTorrentSearchRelease,
} from './torrentSearchTelegram';

export interface TelegramCallbackQuery {
    data?: string;
    from: TelegramUser;
    id: string;
    message?: TelegramMessage;
}

function answerCallbackQuery({
    callbackQueryId,
    text,
}: {
    callbackQueryId: string;
    text: string;
}): Promise<void> {
    return callTelegramApi({
        method: 'answerCallbackQuery',
        token: TG_TOKEN_SENAEV_COM_BOT,
        body: {
            callback_query_id: callbackQueryId,
            text,
        },
    });
}

function createDownloadStartedMarkdown({
    release,
    startedAt,
    user,
}: {
    release: ProwlarrRelease;
    startedAt: Date;
    user: TelegramUser;
}): string {
    const startedBy = [
        user.first_name,
        user.username ? `@${user.username}` : undefined,
    ]
        .filter(Boolean)
        .join(' ');

    const size = isUnsignedInteger(release.size) ? formatBytes(release.size) : 'no-size';
    const requestTime = startedAt.toISOString();
    const details = [
        `- **Индексер:** ${escapeTelegramMarkdown(release.indexer ?? 'unknown')}`,
        `- **Размер:** ${escapeTelegramMarkdown(size)}`,
        `- **Сиды:** ${release.seeders ?? release.peers ?? 0}`,
        `- **Личи:** ${release.leechers ?? '?'}`,
        release.publishDate && `- **Дата публикации:** ${escapeTelegramMarkdown(release.publishDate)}`,
        `- **Кто:** ${escapeTelegramMarkdown(startedBy)}`,
        `- **Когда:** ${escapeTelegramMarkdown(requestTime)}`,
    ]
        .filter(Boolean)
        .join('\n');

    const trackerLink = release.infoUrl && telegramLink({
        text: 'Страница раздачи',
        url: release.infoUrl,
    });

    return [
        '👀 **Запрос на загрузку файла получен**',
        telegramBold(release.title ?? 'Untitled'),
        details,
        trackerLink,
    ]
        .filter(Boolean)
        .join('\n\n');
}

function createDownloadProgressText({
    elapsedSeconds,
    release,
}: {
    elapsedSeconds: number;
    release: ProwlarrRelease;
}): string {
    const joinedPath = [
        `⬇️ ${release.title ?? 'Untitled'}`,
        '',
        `⏳ Отправляю в qBittorrent… ${elapsedSeconds} сек`,
    ].join('\n');

    return escapeTelegramMarkdown(joinedPath);
}

async function sendCallbackQueryErrorMessage({
    errorMessage,
    message,
}: {
    errorMessage: string;
    message: TelegramMessage;
}): Promise<void> {
    await createTelegramRichMessage({
        token: TG_TOKEN_SENAEV_COM_BOT,
        chatId: String(message.chat.id),
        markdown: escapeTelegramMarkdown(`❌ ${errorMessage}`),
        media: [],
        replyToMessageId: message.message_id,
    });
}

interface CallbackQueryState {
    answered: boolean;
    progressMessage?: TelegramProgressMessage;
}

/**
 * Telegram accepts the answer only for about 15 seconds after the button press, and a missing
 * answer only keeps the loading indicator on the button. So a failed answer is logged, never
 * reported to the chat as a failure of the action itself.
 */
async function answerCallbackQueryOnce({
    callbackQueryId,
    state,
    text,
}: {
    callbackQueryId: string;
    state: CallbackQueryState;
    text: string;
}): Promise<void> {
    if (state.answered) {
        return;
    }

    state.answered = true;

    logger.info({ text }, '👉 Answering Telegram callback query');
    try {
        await answerCallbackQuery({
            callbackQueryId,
            text,
        });
        logger.info({ text }, '✅ Answered Telegram callback query');
    } catch (error) {
        logger.warn({
            err: error,
            text,
        }, '⚠️ Could not answer Telegram callback query');
    }
}

async function processMediaServerCallbackQueryInternal({
    callbackQuery,
    workspaceName,
    state,
}: {
    callbackQuery: TelegramCallbackQuery;
    workspaceName: string;
    state: CallbackQueryState;
}): Promise<void> {
    const {
        data, from, message,
    } = callbackQuery;

    if (!data) {
        throw new Error('Telegram callback query has no data');
    }

    const [
        namespace,
        action,
        sessionId,
        rawValue,
    ] = data.split(':');

    if (namespace !== 'torrent') {
        throw new Error('Unsupported action');
    }

    if (!action) {
        throw new Error('Missing action');
    }

    if (!sessionId) {
        throw new Error('Search expired');
    }

    if (rawValue === undefined) {
        throw new Error('Missing value');
    }

    if (!message || !isObjectOrArray(message.chat)) {
        throw new Error('Search message is gone');
    }

    if (!from) {
        throw new Error('Sender is missing');
    }

    if (action === 'page') {
        const page = Number(rawValue);

        assertUnsignedInteger(page);

        logger.info({
            page,
            sessionId,
        }, '👉 Opening torrent search page');
        await editTelegramMessageWithTorrentSearchView({
            chatId: String(message.chat.id),
            messageId: message.message_id,
            page,
            sessionId,
        });
        logger.info({
            page,
            sessionId,
        }, '✅ Opened torrent search page');

        await answerCallbackQueryOnce({
            callbackQueryId: callbackQuery.id,
            state,
            text: '👌 Page opened',
        });

        return;
    }

    if (action === 'download') {
        const releaseIndex = Number(rawValue);

        assertUnsignedInteger(releaseIndex);

        const release = getTorrentSearchRelease({
            releaseIndex,
            sessionId,
        });

        if (!release) {
            throw new Error('☠️ Поиск устарел, запустите новый');
        }

        logger.info(
            {
                sessionId,
                releaseIndex,
                title: release.title,
            },
            '👉 Starting torrent download'
        );

        // Prowlarr can answer later than Telegram still accepts the answer to the button press.
        await answerCallbackQueryOnce({
            callbackQueryId: callbackQuery.id,
            state,
            text: '⏳ Sending to qBittorrent',
        });

        // Handing a release to qBittorrent goes through Prowlarr and can take minutes, so
        // this reports into its own message rather than overwriting the search results --
        // the result list keeps its buttons and stays usable for the next release.
        const progressMessage = startTelegramMarkdownProgressMessage({
            chatId: String(message.chat.id),
            replyToMessageId: message.message_id,
            buildText: (elapsedSeconds) => createDownloadProgressText({
                elapsedSeconds,
                release,
            }),
        });

        // The handle rather than the id, so the failure path below reports into this message
        // through the same write chain as the refresh instead of racing it.
        state.progressMessage = progressMessage;

        // A throw from here on is caught upstream, which finishes the message with the error
        // and stops the refresh with it.
        // The download client of a media workspace has the same name in Prowlarr.
        await downloadProwlarrRelease(release, workspaceName);

        logger.info('👉 Editing Telegram message with started download details');
        await progressMessage.finish({
            text: createDownloadStartedMarkdown({
                release,
                startedAt: new Date(),
                user: from,
            }),
        });
        logger.info({ title: release.title }, '✅ Started torrent download');

        return;
    }

    throw new Error('Unsupported action');
}

export async function processMediaServerCallbackQuery({
    callbackQuery,
    workspaceName,
}: {
    callbackQuery: TelegramCallbackQuery;
    /** The media workspace of the chat: it gets the download. */
    workspaceName: string;
}): Promise<void> {
    const state: CallbackQueryState = { answered: false };

    try {
        await processMediaServerCallbackQueryInternal({
            callbackQuery,
            workspaceName,
            state,
        });
    } catch (error) {
        const errorMessage = stringifyUnknownError(error);

        logger.error({
            err: error,
            callbackQuery,
        }, errorMessage);

        logger.info({ errorMessage }, '👉 Sending Telegram chat message with callback query error');
        let answerText = '❌ Error details sent to chat';

        try {
            // The download already has a message of its own counting the seconds, so put the
            // failure there instead of leaving it stuck on the last tick beside a new message.
            if (state.progressMessage) {
                await state.progressMessage.finish({ text: escapeTelegramMarkdown(`❌ ${errorMessage}`) });
            } else {
                await sendCallbackQueryErrorMessage({
                    errorMessage,
                    message: callbackQuery.message!,
                });
            }

            logger.info({ errorMessage }, '✅ Sent Telegram chat message with callback query error');
        } catch (sendError) {
            answerText = errorMessage;
            logger.error(
                {
                    err: sendError,
                    callbackQuery,
                    errorMessage,
                },
                '❌ Failed to send Telegram chat message with callback query error'
            );
        }

        await answerCallbackQueryOnce({
            callbackQueryId: callbackQuery.id,
            state,
            text: answerText,
        });
    }
}
