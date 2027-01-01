import { isPositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import { isObjectOrArray } from 'senaev-utils/src/types/Object/Object';
import { isString } from 'senaev-utils/src/utils/String/isString';
import { TelegramMessage, TelegramUser } from 'senaev-utils/src/utils/TelegramApi/types';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';

import { describeTelegramUpdate } from './describeTelegramUpdate';
import {
    DIARY_TRACKING_SENAEV_CHAT_ID,
    OBSIDIAN_TASKS_CHAT_ID,
    TG_CLUSTER_CHAT_ID,
    TG_SENAEV_COM_BOT_DIRECT_MESSAGE_WITH_OWNER_CHAT_ID,
    TRICKY_DAD_CHAT_ID,
} from './env';
import { IGNORED_CHATS_WHITELIST } from './ignoredChatsWhitelist';
import { logger } from './logger';
import type { MediaServerHelperApi } from './mediaServerHelperApi';
import type { MediaWorkspace } from './mediaWorkspaces/parseMediaWorkspaces';
import { processClusterChatMessage } from './processClusterChatMessage';
import {
    processMediaServerCallbackQuery,
    TelegramCallbackQuery,
} from './processMediaServerCallbackQuery';
import { processMediaServerChatMessage } from './processMediaServerChatMessage';
import { isDiaryTrackingItemButton } from './diaryTrackingItems/diaryTrackingItemsMessage';
import type { DiaryTrackingItemsReminder } from './diaryTrackingItems/diaryTrackingItemsReminder';
import { isNodeShellApprovalButton } from './nodeShell/approvalMessage';
import { markUnknownApprovalMessage } from './nodeShell/markUnknownApprovalMessage';
import type { NodeCommandRequests } from './nodeShell/nodeCommandRequests';
import { processNodeShellCallbackQuery } from './nodeShell/processNodeShellCallbackQuery';
import type { ObsidianSyncApi } from './obsidianSyncApi';
import { processOwnerDirectMessage } from './processOwnerDirectMessage';
import { processTrickyDadChatMessage } from './trickyDad/processTrickyDadChatMessage';
import type { TrickyDadApis } from './trickyDad/runTrickyDadCommand';

/** A media workspace with the client of its own media-server-helper. */
export type ConnectedMediaWorkspace = Pick<MediaWorkspace, 'name' | 'telegramChatId'> & {
    mediaServerHelperApi: MediaServerHelperApi;
};

export async function processTelegramWebhookData({
    botUser,
    update,
    obsidianSyncApi,
    mediaWorkspaces,
    nodeCommandRequests,
    diaryTrackingItemsReminder,
    trickyDadApis,
}: {
    botUser: TelegramUser;
    update: JsonObject;
    obsidianSyncApi: Pick<ObsidianSyncApi, 'addObsidianReminders' | 'createShortLink'>;
    trickyDadApis: TrickyDadApis;
    mediaWorkspaces: readonly ConnectedMediaWorkspace[];
    nodeCommandRequests: Pick<NodeCommandRequests, 'decide'>;
    diaryTrackingItemsReminder: Pick<DiaryTrackingItemsReminder, 'pressButton'>;
}): Promise<void> {
    logger.info('👉 processTelegramWebhookData');
    const { callback_query, message } = update;

    if (isObjectOrArray(callback_query)) {
        const { message: callbackMessage } = callback_query;

        if (!isObjectOrArray(callbackMessage) || !isObjectOrArray(callbackMessage.chat)) {
            throw new Error('❌ Telegram callback query has no message chat information');
        }

        const chatIdStr = String(callbackMessage.chat.id);

        if (chatIdStr === TG_SENAEV_COM_BOT_DIRECT_MESSAGE_WITH_OWNER_CHAT_ID) {
            logger.info({ callbackQueryId: callback_query.id }, '🆕 Received callback query in owner direct message chat');
            const { id, data } = callback_query as unknown as TelegramCallbackQuery;

            if (isNodeShellApprovalButton(data)) {
                const approval = await processNodeShellCallbackQuery({
                    id,
                    data,
                });

                if (approval !== undefined && nodeCommandRequests.decide(approval.requestId, approval.decision) === 'not_found') {
                    await markUnknownApprovalMessage({
                        chatId: chatIdStr,
                        message: callbackMessage,
                    });
                }

                return;
            }

            throw new Error(`❌ Received Telegram callback query with unknown button data=[${data}] in owner direct message chat`);
        }

        if (chatIdStr === DIARY_TRACKING_SENAEV_CHAT_ID) {
            logger.info({ callbackQueryId: callback_query.id }, '🆕 Received callback query in diary tracking chat');
            const {
                id, data, from,
            } = callback_query;

            if (!isString(id) || !isObjectOrArray(from) || !isPositiveInteger(from.id)) {
                throw new Error('❌ Telegram callback query in diary tracking chat has no id or sender id');
            }

            if (!isString(data) || !isDiaryTrackingItemButton(data)) {
                throw new Error(`❌ Received Telegram callback query with unknown button data=[${String(data)}] in diary tracking chat`);
            }

            await diaryTrackingItemsReminder.pressButton({
                id,
                data,
                userId: from.id,
            });

            return;
        }

        const mediaWorkspace = mediaWorkspaces.find(({ telegramChatId }) => telegramChatId === chatIdStr);

        if (!mediaWorkspace) {
            throw new Error(`❌ Received Telegram callback query from unexpected chat id=[${chatIdStr}]`);
        }

        logger.info(
            {
                mediaWorkspace: mediaWorkspace.name,
                callbackQueryId: callback_query.id,
            },
            '🆕 Received callback query in media server chat'
        );
        await processMediaServerCallbackQuery({
            callbackQuery: callback_query as unknown as TelegramCallbackQuery,
            workspaceName: mediaWorkspace.name,
        });

        return;
    }

    if (!isObjectOrArray(message)) {
        const describeTelegramUpdateResult = describeTelegramUpdate(update);

        throw new Error(`❌ Unsupported Telegram update type received in Webhook Data topic [${JSON.stringify(describeTelegramUpdateResult)}]`);
    }

    const { chat, from } = message;

    if (!isObjectOrArray(from)) {
        throw new Error('❌ Telegram message has no sender information');
    }

    const senderId = from.id;

    if (!senderId) {
        throw new Error('❌ Telegram message sender has no id');
    }

    if (senderId === botUser.id) {
        logger.info('🤖 Ignoring message sent by the bot itself');

        return;
    }

    if (!isObjectOrArray(chat)) {
        throw new Error('❌ Telegram message has no chat information');
    }

    const chatIdStr = String(chat.id);

    if (!chatIdStr) {
        throw new Error('❌ Telegram message chat has no id');
    }

    const mediaWorkspace = mediaWorkspaces.find(({ telegramChatId }) => telegramChatId === chatIdStr);

    if (mediaWorkspace) {
        logger.info(
            {
                mediaWorkspace: mediaWorkspace.name,
                messageId: message.message_id,
            },
            '🆕 Received new message in media server chat'
        );
        await processMediaServerChatMessage({
            message: message as TelegramMessage,
            mediaServerHelperApi: mediaWorkspace.mediaServerHelperApi,
        });

        return;
    }

    if (chatIdStr === TG_CLUSTER_CHAT_ID) {
        logger.info({ messageId: message.message_id }, '🆕 Received new message in cluster chat');
        processClusterChatMessage(message as TelegramMessage);

        return;
    }

    if (chatIdStr === OBSIDIAN_TASKS_CHAT_ID) {
        logger.info({ messageId: message.message_id }, '🆕 Received new message in tasks chat');
        await processTrickyDadChatMessage(message as TelegramMessage, 'Tasks Telegram chat', trickyDadApis);

        return;
    }

    if (chatIdStr === TRICKY_DAD_CHAT_ID) {
        logger.info({ messageId: message.message_id }, '🆕 Received new message in tricky dad chat');
        await processTrickyDadChatMessage(message as TelegramMessage, 'Tricky Dad Telegram chat', trickyDadApis);

        return;
    }

    if (chatIdStr === TG_SENAEV_COM_BOT_DIRECT_MESSAGE_WITH_OWNER_CHAT_ID) {
        logger.info(
            { messageId: message.message_id },
            '🆕 Received new message in owner direct message chat'
        );
        await processOwnerDirectMessage(message as TelegramMessage, obsidianSyncApi);

        return;
    }

    const ignoredChatName = IGNORED_CHATS_WHITELIST.get(chatIdStr);

    if (ignoredChatName) {
        logger.info(
            { messageId: message.message_id },
            `🔕 Ignoring message from whitelisted chat [${ignoredChatName}]`
        );

        return;
    }

    throw new Error(`❌ Received Telegram message from unexpected chat id=[${chat.id}]`);
}
