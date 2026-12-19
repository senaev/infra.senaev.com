import { wrapError } from 'senaev-utils/src/utils/Error/wrapError';
import { answerTelegramCallbackQuery } from 'senaev-utils/src/utils/TelegramApi/answerTelegramCallbackQuery';
import { createTelegramRichMessage } from 'senaev-utils/src/utils/TelegramApi/createTelegramRichMessage';
import { deleteTelegramMessage } from 'senaev-utils/src/utils/TelegramApi/deleteTelegramMessage';
import { editTelegramRichMessage } from 'senaev-utils/src/utils/TelegramApi/editTelegramRichMessage';

import { logger } from '../logger';

import type { DiaryTrackingItemsChat } from './diaryTrackingItemsReminder';

/** A chat with the bot `token`: for the diary tracking items, the owner's chat with the senaev.com bot. */
export function createDiaryTrackingItemsChat({ chatId, token }: { chatId: string; token: string }): DiaryTrackingItemsChat {
    return {
        send: ({ text, replyMarkup }) => createTelegramRichMessage({
            chatId,
            token,
            markdown: text,
            media: [],
            ...(replyMarkup !== undefined && { replyMarkup }),
        }),
        edit: async (messageId, { text, replyMarkup }) => {
            await editTelegramRichMessage({
                chatId,
                messageId,
                token,
                markdown: text,
                media: [],
                replyMarkup,
            });
        },
        delete: (messageId) => deleteTelegramMessage({
            token,
            chatId,
            messageId,
        }),
        answerButton: async (callbackQueryId, text) => {
            await answerTelegramCallbackQuery({
                token,
                callbackQueryId,
                ...(text !== undefined && { text }),
            }).catch((error: unknown) => {
                logger.warn({
                    err: wrapError(error),
                    callbackQueryId,
                }, '⚠️ Failed to answer a diary tracking item button press');
            });
        },
    };
}
