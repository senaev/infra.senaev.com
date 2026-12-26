import { isObjectOrArray } from 'senaev-utils/src/types/Object/Object';
import { isString } from 'senaev-utils/src/utils/String/isString';
import { downloadFileFromTelegramMessage } from 'senaev-utils/src/utils/TelegramApi/downloadFileFromTelegramMessage';
import { sendTelegramMessage } from 'senaev-utils/src/utils/TelegramApi/sendTelegramMessage';
import { setTelegramMessageReaction } from 'senaev-utils/src/utils/TelegramApi/setTelegramMessageReaction';
import { TelegramMessage } from 'senaev-utils/src/utils/TelegramApi/types';
import { escapeTelegramMarkdown } from 'senaev-utils/src/utils/TelegramApi/formatTelegramMarkdown/formatTelegramMarkdown';
import { type TelegramProgressMessage } from 'senaev-utils/src/utils/TelegramApi/startTelegramProgressMessage';

import { TG_TOKEN_SENAEV_COM_BOT } from './env';
import { logger } from './logger';
import type { MediaServerHelperApi } from './mediaServerHelperApi';
import { parseTextOrAudioMessageFromTelegram } from './parseTextOrAudioMessageFromTelegram';
import { searchProwlarr } from './prowlarr';
import { startTelegramMarkdownProgressMessage } from './telegramMarkdownMessages';
import {
    buildTorrentSearchProgressText,
    buildTorrentSearchTimeoutText,
    buildTorrentSearchUnavailableTrackersText,
    createTorrentSearchView,
} from './torrentSearchTelegram';

interface SearchProgress {
    message?: TelegramProgressMessage;
}

async function processMediaServerChatMessageInternal({
    message, mediaServerHelperApi, progress,
}: {
    message: TelegramMessage;
    mediaServerHelperApi: MediaServerHelperApi;
    progress: SearchProgress;
}): Promise<string | undefined> {
    const text = await parseTextOrAudioMessageFromTelegram(message);

    if (text) {
        const query = text.trim();

        if (!query) {
            logger.error('❌ Search query is empty');

            return '❌ Search query is empty';
        }

        logger.info({ query }, '👉 Searching torrents in Prowlarr');

        const progressMessage = startTelegramMarkdownProgressMessage({
            chatId: String(message.chat.id),
            replyToMessageId: message.message_id,
            buildText: (elapsedSeconds) => buildTorrentSearchProgressText({
                elapsedSeconds,
                query,
            }),
        });

        // Hand the whole handle to the caller, not just the id, so a failed search reports
        // into this same message instead of leaving the placeholder counting forever next to
        // a new error message -- and so that report goes through the same write chain as the
        // refresh rather than racing it.
        progress.message = progressMessage;

        // A throw from here on is caught upstream, which finishes the message with the error
        // and stops the refresh with it.
        const searchResult = await searchProwlarr(query);

        if (searchResult.type === 'timeout') {
            await progressMessage.finish({ text: buildTorrentSearchTimeoutText(query) });

            return undefined;
        }

        const { hasUnavailableTrackers, releases } = searchResult;

        if (hasUnavailableTrackers) {
            await progressMessage.finish({ text: buildTorrentSearchUnavailableTrackersText(query) });

            return undefined;
        }

        logger.info({ count: releases.length }, '✅ Found torrent releases');

        const view = createTorrentSearchView({
            page: 0,
            query,
            releases,
        });

        await progressMessage.finish({
            text: view.text,
            replyMarkup: view.replyMarkup,
        });

        logger.info({ sessionId: view.sessionId }, '✅ Sent torrent search results');

        return undefined;
    }

    if (!message.document) {
        logger.error('❌ No documents (torrent files)');

        return undefined;
    }

    const fileName = message.document.file_name ?? message.document.file_id;

    logger.info({ fileName }, '👉 Processing new document message from Telegram channel');
    const { bytes } = await downloadFileFromTelegramMessage({
        fileId: message.document.file_id,
        token: TG_TOKEN_SENAEV_COM_BOT,
    });
    const buffer = Buffer.from(bytes);

    logger.info({ sizeBytes: buffer.length }, '✅ Downloaded file from Telegram');

    logger.info({ fileName }, '👉 Sending torrent file to media-server-helper');
    await mediaServerHelperApi.sendTorrentFile({
        buffer,
        fileName,
    });
    logger.info({ fileName }, '✅ Sent torrent file to media-server-helper');

    return undefined;
}

export async function processMediaServerChatMessage({ message, mediaServerHelperApi }: {
    message: TelegramMessage;
    mediaServerHelperApi: MediaServerHelperApi;
}): Promise<void> {
    try {
        await setTelegramMessageReaction({
            chatId: message.chat.id,
            messageId: message.message_id,
            token: TG_TOKEN_SENAEV_COM_BOT,
            reactions: ['👀'],
        });
    } catch (error) {
        const cause = error instanceof Error ? error.cause ?? error : error;
        const code = isObjectOrArray(cause) && isString(cause.code) ? cause.code : undefined;

        logger.warn({
            messageId: message.message_id,
            code,
        }, '⚠️ Failed to react to media server message');
    }

    const progress: SearchProgress = {};

    try {
        logger.info('👉 Start processing message in processMediaServerChatMessage');
        const responseMessage = await processMediaServerChatMessageInternal({
            message,
            mediaServerHelperApi,
            progress,
        });

        logger.info({ responseMessage }, '✅ Finish processing message in processMediaServerChatMessage');

        if (responseMessage) {
            logger.info({ responseMessage }, '👉 Sending response message');
            await sendTelegramMessage({
                token: TG_TOKEN_SENAEV_COM_BOT,
                chatId: String(message.chat.id),
                text: escapeTelegramMarkdown(responseMessage),
                replyToMessageId: message.message_id,
            });
            logger.info('✅ Sent response message');
        }
    } catch (error) {
        const errorMessage = `❌ ${error}`;

        logger.error(error, '❌ processMediaServerChatMessage error');

        if (progress.message) {
            logger.info('👉 Editing torrent search message with error');
            await progress.message.finish({ text: escapeTelegramMarkdown(errorMessage) });
            logger.info('✅ Edited torrent search message with error');

            return;
        }

        logger.info('👉 Sending error message');
        await sendTelegramMessage({
            token: TG_TOKEN_SENAEV_COM_BOT,
            chatId: String(message.chat.id),
            text: escapeTelegramMarkdown(errorMessage),
            replyToMessageId: message.message_id,
        });
        logger.info('✅ Sent error message');
    }
}
