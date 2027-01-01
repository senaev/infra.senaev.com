import { wrapError } from 'senaev-utils/src/utils/Error/wrapError';
import { editTelegramMessage } from 'senaev-utils/src/utils/TelegramApi/editTelegramMessage';
import {
    escapeTelegramMarkdown, telegramSpacedLines,
} from 'senaev-utils/src/utils/TelegramApi/formatTelegramMarkdown/formatTelegramMarkdown';
import type { TelegramMessage } from 'senaev-utils/src/utils/TelegramApi/types';

import { TG_TOKEN_SENAEV_COM_BOT } from '../env';
import { logger } from '../logger';

export const UNKNOWN_REQUEST_OUTCOME = '👻 Unknown request: cluster-helper does not know this command any more, probably because it restarted. Nothing ran. Ask the agent to submit it again.';

/**
 * Rewrites the approval message of a request that cluster-helper no longer knows: the text
 * stays (as plain text, the formatting is not in the callback), the buttons go, and the
 * outcome line says that nothing ran.
 */
export async function markUnknownApprovalMessage(message: Pick<TelegramMessage, 'message_id' | 'chat' | 'text'> | undefined): Promise<void> {
    if (message === undefined) {
        logger.warn('⚠️ The approval message of an unknown node command request is too old to edit');

        return;
    }

    try {
        await editTelegramMessage({
            chatId: String(message.chat.id),
            messageId: message.message_id,
            text: telegramSpacedLines([
                ...message.text === undefined ? [] : [escapeTelegramMarkdown(message.text)],
                escapeTelegramMarkdown(UNKNOWN_REQUEST_OUTCOME),
            ]),
            replyMarkup: { inline_keyboard: [] },
            token: TG_TOKEN_SENAEV_COM_BOT,
        });
    } catch (error) {
        logger.error({
            err: wrapError(error),
            messageId: message.message_id,
        }, '❌ Failed to mark the approval message of an unknown node command request');
    }
}
