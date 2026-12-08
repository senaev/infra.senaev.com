import { wrapError } from 'senaev-utils/src/utils/Error/wrapError';
import { answerTelegramCallbackQuery } from 'senaev-utils/src/utils/TelegramApi/answerTelegramCallbackQuery';

import { TG_TOKEN_SENAEV_COM_BOT } from '../env';
import { logger } from '../logger';
import type { TelegramCallbackQuery } from '../processMediaServerCallbackQuery';

import { parseApprovalCallback } from './approvalMessage';

/** Acknowledges the button press from the owner's private chat and returns its decision. */
export async function processNodeShellCallbackQuery(callbackQuery: Pick<TelegramCallbackQuery, 'id' | 'data'>): Promise<ReturnType<typeof parseApprovalCallback>> {
    const parsed = parseApprovalCallback(callbackQuery.data);

    await answerTelegramCallbackQuery({
        token: TG_TOKEN_SENAEV_COM_BOT,
        callbackQueryId: callbackQuery.id,
        ...(parsed === undefined && { text: 'Unknown button' }),
    }).catch((error: unknown) => {
        logger.warn({
            err: wrapError(error),
            callbackQueryId: callbackQuery.id,
        }, '⚠️ Failed to answer node-shell approval button press');
    });

    return parsed;
}
