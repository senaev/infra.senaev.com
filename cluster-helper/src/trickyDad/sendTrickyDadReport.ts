import {
    escapeTelegramMarkdown,
    telegramBold,
    telegramExpandableBlockquote,
} from 'senaev-utils/src/utils/TelegramApi/formatTelegramMarkdown/formatTelegramMarkdown';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { createTelegramRichMessage } from 'senaev-utils/src/utils/TelegramApi/createTelegramRichMessage';

import { OBSIDIAN_TASKS_CHAT_ID, TG_TOKEN_SENAEV_COM_BOT } from '../env';
import { logger } from '../logger';

import type { TrickyDadCommandResult } from './runTrickyDadCommand';
import { TRICKY_DAD_SOURCES, type TrickyDadSource } from './TrickyDadSource';

export function isTrickyDadCommandFailed(result: TrickyDadCommandResult): boolean {
    return result.error !== null || result.actionResults.some(({ error }) => {
        return error !== null;
    });
}

/**
 * The chats that get the report: the report chat of each action, and the source chat, so
 * the sender always sees the result. A command fallback goes to the tasks chat, where failures are
 * watched.
 */
export function getTrickyDadReportChatIds(result: TrickyDadCommandResult, source: TrickyDadSource): string[] {
    const reportChatIds = result.isCommandFallback
        ? [OBSIDIAN_TASKS_CHAT_ID]
        : result.actionResults.map(({ action }) => {
            return action.reportChatId;
        });
    const { chatId: sourceChatId } = TRICKY_DAD_SOURCES[source];

    return [
        ...new Set([
            ...reportChatIds,
            ...sourceChatId ? [sourceChatId] : [],
        ]),
    ];
}

export function formatTrickyDadReport({
    command,
    source,
    durationSeconds,
    result,
}: {
    command: string;
    source: TrickyDadSource;
    durationSeconds: string;
    result: TrickyDadCommandResult;
}): string {
    const parts = result.actionResults.map(({ action, output }) => {
        // A command fallback is an unclassified command saved as-is: ❌ shows that classification failed.
        const entryEmoji = result.isCommandFallback ? '❌' : action.emoji;

        return [
            // Rich-message Markdown folds soft newlines inside a paragraph. Use list
            // items so every entry remains a separate row in Telegram.
            action.entries.map((entry) => {
                return `- ${entryEmoji} ${telegramBold(entry)}`;
            }).join('\n'),
            output.map((line) => {
                return escapeTelegramMarkdown(line);
            }).join('\n\n'),
        ].filter(Boolean).join('\n\n');
    });

    const destination = result.actionResults
        .map(({ action }) => {
            return `${action.emoji} ${action.type}`;
        })
        .join(', ');
    const llmAttempts = result.llmAttempts
        .map(({
            provider, durationMs, error,
        }) => {
            return `${provider} ${durationMs}ms ${error ? '❌' : '✅'}`;
        })
        .join(' → ');

    // Raw values: telegramExpandableBlockquote escapes each line it is given, so escaping
    // here as well would show the escapes to the reader.
    const detailLines = [
        `🗣️ Команда: ${command}`,
        `📡 Откуда: ${source}`,
        `📍 Куда: ${result.isCommandFallback ? '❌ command fallback → ' : ''}${destination}`,
        `⏱️ Время: ${durationSeconds}s`,
        `🤖 LLM: ${llmAttempts || 'none'}`,
        ...result.actionResults.map(({ action, durationMs }) => {
            return `🗄️ ${action.type}: ${durationMs}ms`;
        }),
        ...result.llmAttempts.flatMap(({ provider, error }) => {
            return error ? [`❌ ${provider}: ${error}`] : [];
        }),
        ...result.error ? [result.error] : [],
        ...result.actionResults.flatMap(({ error }) => {
            return error ? [error] : [];
        }),
    ];

    return [
        ...parts,
        telegramExpandableBlockquote(detailLines),
    ].join('\n\n');
}

export async function sendTrickyDadReport({
    command,
    source,
    durationSeconds,
    result,
    replyToMessageId,
}: {
    command: string;
    source: TrickyDadSource;
    durationSeconds: string;
    result: TrickyDadCommandResult;
    replyToMessageId?: number;
}): Promise<void> {
    const { chatId: sourceChatId } = TRICKY_DAD_SOURCES[source];

    // A source without a Telegram chat (Alisa) already got its answer out loud, so a
    // successful command needs no Telegram confirmation. A failure is still reported,
    // because otherwise it would be lost entirely.
    if (!sourceChatId && !isTrickyDadCommandFailed(result)) {
        logger.info({ source }, '🔕 Skipping tricky dad report for a non-Telegram source');

        return;
    }

    const text = formatTrickyDadReport({
        command,
        source,
        durationSeconds,
        result,
    });

    const chatIds = getTrickyDadReportChatIds(result, source);
    const mappedItems = chatIds.map(async (chatId) => {
        logger.info({
            chatId,
            source,
        }, '👉 Sending tricky dad report');

        await createTelegramRichMessage({
            token: TG_TOKEN_SENAEV_COM_BOT,
            chatId,
            markdown: text,
            media: [],
            ...(chatId === sourceChatId && replyToMessageId !== undefined && { replyToMessageId }),
        });
    });
    const deliveries = await Promise.allSettled(mappedItems);
    const failures = deliveries.flatMap((delivery, index) => {
        if (delivery.status === 'fulfilled') {
            return [];
        }

        const chatId = chatIds[index];

        logger.error({
            chatId,
            err: delivery.reason,
        }, '❌ Failed to deliver tricky dad report');

        return [new Error(`Failed to deliver report to chat ${chatId}: ${stringifyUnknownError(delivery.reason)}`)];
    });

    if (failures.length > 0) {
        throw new AggregateError(failures, 'Failed to deliver tricky dad report to one or more chats');
    }
}

export async function sendTrickyDadErrorReport({
    command,
    err,
}: {
    command: string;
    err: unknown;
}): Promise<void> {
    logger.info('👉 Sending tricky dad error report');

    const text = escapeTelegramMarkdown(`❌ Failed to process command=[${command}]: ${stringifyUnknownError(err)}`);

    await createTelegramRichMessage({
        token: TG_TOKEN_SENAEV_COM_BOT,
        chatId: OBSIDIAN_TASKS_CHAT_ID,
        markdown: text,
        media: [],
    });
}
