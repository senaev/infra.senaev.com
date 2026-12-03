import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { sendTelegramMessage } from 'senaev-utils/src/utils/TelegramApi/sendTelegramMessage';
import { escapeTelegramMarkdown } from 'senaev-utils/src/utils/TelegramApi/formatTelegramMarkdown/formatTelegramMarkdown';
import { isString } from 'senaev-utils/src/utils/String/isString';

import { TG_TOKEN_SENAEV_COM_BOT, OBSIDIAN_TASKS_CHAT_ID } from '../env';
import { getRandomValueFromArray } from '../getRandomValueFromArray';
import type { LlmProvider } from '../llm/llmProviders';
import { logger } from '../logger';

import type { TrickyDadObsidianSyncApi } from './actions/TrickyDadAction';
import { runTrickyDadCommand } from './runTrickyDadCommand';
import { sendTrickyDadErrorReport, sendTrickyDadReport } from './sendTrickyDadReport';
import { TRICKY_DAD_FUNNY_RESPONSES } from './TRICKY_DAD_FUNNY_RESPONSES';

/**
 * Synchronous on purpose. Alisa times out quickly, so the command is dispatched as a
 * background promise and an immediate acknowledgement is returned at once, without awaiting it.
 */
export function handleAlisaRequest(
    body: unknown,
    obsidianSyncApi: TrickyDadObsidianSyncApi,
    llmProviders: LlmProvider[]
): string {
    const startTime = Date.now();

    try {
        if (!body) {
            throw new Error('Missing request body');
        }

        const { request } = body as Record<string, unknown>;

        if (!request) {
            throw new Error('Missing request field in body');
        }

        const { command } = request as Record<string, unknown>;

        if (!isString(command)) {
            throw new Error('Missing command field in request');
        }

        logger.info({ command }, '🆕 Received Alisa command');

        if (command.trim() === '') {
            const err = new Error('Empty command received from Alisa');

            logger.error({
                err,
                command,
            }, '❌ Empty Alisa command');
            sendTrickyDadErrorReport({
                command,
                err,
            }).catch((sendErr) => {
                logger.error(sendErr, '❌ Failed to send empty-command error to Telegram');
            });

            return 'Ничего не понял. Можете, пожалуйста, повторить?';
        }

        runTrickyDadCommand(command, 'Alisa', obsidianSyncApi, llmProviders)
            .then((result) =>
                sendTrickyDadReport({
                    command,
                    source: 'Alisa',
                    durationSeconds: ((Date.now() - startTime) / 1000).toFixed(2),
                    result,
                }))
            .catch((err) => {
                logger.error(err, '❌ Failed to process Alisa command');
                sendTrickyDadErrorReport({
                    command,
                    err,
                }).catch((sendErr) => {
                    logger.error(sendErr, '❌ Failed to send error message to Telegram');
                });
            });

        const responseText = getRandomValueFromArray(TRICKY_DAD_FUNNY_RESPONSES);

        logger.info({ responseText }, '👉 Sending immediate response for Alisa command');

        return responseText;
    } catch (err) {
        logger.error(err, '❌ Failed to process Alisa command');

        sendTelegramMessage({
            token: TG_TOKEN_SENAEV_COM_BOT,
            chatId: String(OBSIDIAN_TASKS_CHAT_ID),
            text: escapeTelegramMarkdown(`❌ Sync error processing Alisa command: ${stringifyUnknownError(err)}`),
        }).catch((sendErr) => {
            logger.error(sendErr, '❌ Failed to send error message to Telegram');
        });

        return getRandomValueFromArray([
            'Ой-ой, похоже Папа всех перехитрил и сломался',
            'У Папы что-то пошло не так',
            'Папа сказал что очень тебя любит, но сейчас приболел',
            'Ох, похоже, Папа заболел',
        ]);
    }
}
