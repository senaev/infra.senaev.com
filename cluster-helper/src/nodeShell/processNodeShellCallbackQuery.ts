import { answerTelegramCallbackQuery } from 'senaev-utils/src/utils/TelegramApi/answerTelegramCallbackQuery';

import { TG_SENAEV_COM_BOT_DIRECT_MESSAGE_WITH_OWNER_CHAT_ID, TG_TOKEN_SENAEV_COM_BOT } from '../env';
import type { TelegramCallbackQuery } from '../processMediaServerCallbackQuery';

import { parseApprovalCallback } from './approvalMessage';
import type { NodeCommandRequests } from './nodeCommandRequests';

/**
 * An Approve or Reject button of a node command, in the private chat with the owner. Only the
 * owner decides: in a private chat the chat ID is the user ID.
 */
export async function processNodeShellCallbackQuery({
    callbackQuery, requests,
}: {
    callbackQuery: TelegramCallbackQuery;
    requests: Pick<NodeCommandRequests, 'decide'>;
}): Promise<void> {
    const parsed = parseApprovalCallback(callbackQuery.data);
    let text = 'Unknown button';

    if (String(callbackQuery.from.id) !== TG_SENAEV_COM_BOT_DIRECT_MESSAGE_WITH_OWNER_CHAT_ID) {
        text = 'Only the owner can decide';
    } else if (parsed !== undefined) {
        text = requests.decide(parsed.requestId, parsed.decision);
    }

    await answerTelegramCallbackQuery({
        token: TG_TOKEN_SENAEV_COM_BOT,
        callbackQueryId: callbackQuery.id,
        text,
    });
}
