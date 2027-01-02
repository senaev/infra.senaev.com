import { answerTelegramCallbackQuery } from 'senaev-utils/src/utils/TelegramApi/answerTelegramCallbackQuery';
import { createTelegramRichMessage } from 'senaev-utils/src/utils/TelegramApi/createTelegramRichMessage';
import { deleteTelegramMessage } from 'senaev-utils/src/utils/TelegramApi/deleteTelegramMessage';
import { editTelegramRichMessage } from 'senaev-utils/src/utils/TelegramApi/editTelegramRichMessage';

import { logger } from '../logger';

import type { DiaryTrackingItemsChat } from './diaryTrackingItemsReminder';

export async function answerDiaryTrackingButton({
    token, callbackQueryId, text,
}: {
    token: string; callbackQueryId: string; text: string | undefined;
}): Promise<void> {
    try {
        await answerTelegramCallbackQuery({
            token,
            callbackQueryId,
            ...(text !== undefined && { text }),
        });
    } catch {
        logger.warn('⚠️ Failed to answer a diary tracking item button press');
    }
}

/** A recipient's group chat with the diary tracking bot. */
export function createDiaryTrackingItemsChat({ chatId, token }: { chatId: string; token: string }): DiaryTrackingItemsChat {
    return {
        send: ({ text, replyMarkup }) => createTelegramRichMessage({
            chatId,
            token,
            markdown: text,
            media: [],
            replyMarkup,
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
        answerButton: (callbackQueryId, text) => answerDiaryTrackingButton({
            token,
            callbackQueryId,
            text,
        }),
    };
}
