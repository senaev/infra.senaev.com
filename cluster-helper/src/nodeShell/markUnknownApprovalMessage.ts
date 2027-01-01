import { isPositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';
import { wrapError } from 'senaev-utils/src/utils/Error/wrapError';
import { isString } from 'senaev-utils/src/utils/String/isString';
import { editTelegramMessage } from 'senaev-utils/src/utils/TelegramApi/editTelegramMessage';
import {
    escapeTelegramMarkdown, telegramSpacedLines,
} from 'senaev-utils/src/utils/TelegramApi/formatTelegramMarkdown/formatTelegramMarkdown';

import { TG_TOKEN_SENAEV_COM_BOT } from '../env';
import { logger } from '../logger';

// The request may have been approved and started before the restart, with the buttons left
// because the message edit failed, so "nothing ran" would be a guess.
export const UNKNOWN_REQUEST_OUTCOME = '👻 Unknown request: cluster-helper does not know this command any more, probably because it restarted, so this button does nothing. If it was approved before, check on the node whether it ran before asking the agent to submit it again.';

/**
 * Rewrites the approval message of a request that cluster-helper no longer knows: the text
 * stays (as plain text, the formatting is not in the callback), the buttons go, and the
 * outcome line says that the request is unknown. `message` is the message of the callback
 * query from the Telegram webhook, checked here.
 */
export async function markUnknownApprovalMessage({
    chatId, message,
}: {
    chatId: string;
    message: JsonObject;
}): Promise<void> {
    const { message_id: messageId, text } = message;

    if (!isPositiveInteger(messageId) || (text !== undefined && !isString(text))) {
        logger.warn('⚠️ The approval message of an unknown node command request has no valid message_id or text');

        return;
    }

    try {
        await editTelegramMessage({
            chatId,
            messageId,
            text: telegramSpacedLines([
                ...text === undefined ? [] : [escapeTelegramMarkdown(text)],
                escapeTelegramMarkdown(UNKNOWN_REQUEST_OUTCOME),
            ]),
            replyMarkup: { inline_keyboard: [] },
            token: TG_TOKEN_SENAEV_COM_BOT,
        });
    } catch (error) {
        logger.error({
            err: wrapError(error),
            messageId,
        }, '❌ Failed to mark the approval message of an unknown node command request');
    }
}
