import type { PositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import type { DateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { wrapError } from 'senaev-utils/src/utils/Error/wrapError';
import type { InlineKeyboardMarkup } from 'senaev-utils/src/utils/TelegramApi/types';

import { logger } from '../logger';
import type { ObsidianSyncApi } from '../obsidianSyncApi';

import {
    emptyDiaryTrackingItems, formatDiaryTrackingItemsMessage, parseDiaryTrackingItemButton,
} from './diaryTrackingItemsMessage';

type Message = { text: string; replyMarkup: InlineKeyboardMarkup };

/** The owner's chat with the bot, where the message lives. */
export type DiaryTrackingItemsChat = {
    send: (message: Message) => Promise<PositiveInteger>;
    edit: (messageId: PositiveInteger, message: Message) => Promise<void>;
    delete: (messageId: PositiveInteger) => Promise<void>;
    /** Answers a button press; `text` shows a short notice. */
    answerButton: (callbackQueryId: string, text: string | undefined) => Promise<void>;
};

export type DiaryTrackingItemsVault = Pick<
    ObsidianSyncApi,
    'getDiaryTrackingItems' | 'getDiaryTrackingItemExplanation' | 'setDiaryTrackingItem' | 'setDiaryTrackingItemsMessage'
>;

export type SendDiaryTrackingItemsResult = {
    status: 'sent' | 'already_sent' | 'nothing_to_ask';
    date: DateString;
};

export type DiaryTrackingItemsReminder = ReturnType<typeof createDiaryTrackingItemsReminder>;

/** Telegram's answers to an edit and a delete of a message that is already gone, e.g. deleted by the owner. */
const MESSAGE_TO_EDIT_GONE = 'message to edit not found';
const MESSAGE_TO_DELETE_GONE = 'message to delete not found';

function isError(error: unknown, description: string): boolean {
    const text = stringifyUnknownError(error).toLowerCase();

    return text.includes(description);
}

/** Telegram shows at most 200 characters in the answer to a button press. */
const MAX_ANSWER_LENGTH = 200;

/**
 * The evening message that asks for today's empty diary tracking items, with a button for each value.
 *
 * The daily note keeps the id of the message, so the message is sent once a day and follows the
 * note: each change of the scores, by a button or in Obsidian, edits it, and once every score is
 * set it is deleted. All work on the message of a day runs one at a time, so two quick presses
 * cannot leave it showing an older state.
 */
export function createDiaryTrackingItemsReminder({ vault, chat }: { vault: DiaryTrackingItemsVault; chat: DiaryTrackingItemsChat }) {
    const queues = new Map<DateString, Promise<unknown>>();

    function runInOrder<T>(date: DateString, work: () => Promise<T>): Promise<T> {
        const previous = queues.get(date) ?? Promise.resolve();
        const result = previous.then(work, work);
        const settled = result.catch(() => undefined);

        queues.set(date, settled);
        void settled.then(() => {
            if (queues.get(date) === settled) {
                queues.delete(date);
            }
        });

        return result;
    }

    /**
     * Brings the message of `date` up to date with its daily note. The note keeps the message id for
     * good, so a message that is already deleted, by this or by the owner, stays deleted: an
     * emptied score does not bring it back.
     */
    async function refresh(date: DateString): Promise<void> {
        const state = await vault.getDiaryTrackingItems(date);
        const { messageId } = state;

        if (messageId === null) {
            return;
        }

        if (emptyDiaryTrackingItems(state).length === 0) {
            try {
                await chat.delete(messageId);
                logger.info({ date }, '✅ Every diary tracking item is set, the message is deleted');
            } catch (error) {
                // Any other failure is thrown, so the next change of the note or the next press retries.
                if (!isError(error, MESSAGE_TO_DELETE_GONE)) {
                    throw error;
                }
            }

            return;
        }

        const message = formatDiaryTrackingItemsMessage(state, undefined);

        try {
            await chat.edit(messageId, message);
        } catch (error) {
            if (!isError(error, MESSAGE_TO_EDIT_GONE)) {
                throw error;
            }
        }
    }

    /** Whether the note of `date` keeps `messageId`, or `undefined` when the note cannot be read. */
    async function isMessageKept(date: DateString, messageId: PositiveInteger): Promise<boolean | undefined> {
        try {
            const state = await vault.getDiaryTrackingItems(date);

            return state.messageId === messageId;
        } catch {
            return undefined;
        }
    }

    /** Sends the message for the empty scores of `date`, unless the day already has one or nothing is empty. */
    async function send(date: DateString): Promise<SendDiaryTrackingItemsResult> {
        return await runInOrder(date, async () => {
            const state = await vault.getDiaryTrackingItems(date);

            if (state.messageId !== null) {
                await refresh(date);

                return {
                    status: 'already_sent',
                    date,
                };
            }

            if (emptyDiaryTrackingItems(state).length === 0) {
                return {
                    status: 'nothing_to_ask',
                    date,
                };
            }

            const message = formatDiaryTrackingItemsMessage(state, undefined);
            const messageId = await chat.send(message);

            try {
                await vault.setDiaryTrackingItemsMessage({
                    date,
                    messageId,
                });
            } catch (error) {
                // The id may be kept even though the answer was lost. Delete the message only when the
                // note surely does not have its id: without it nothing would ever edit or delete the
                // message, and deleting a message whose id is kept would lose the day's reminder.
                const kept = await isMessageKept(date, messageId);

                if (kept === true) {
                    return {
                        status: 'sent',
                        date,
                    };
                }

                if (kept === false) {
                    await chat.delete(messageId).catch(() => undefined);
                }

                throw error;
            }

            return {
                status: 'sent',
                date,
            };
        });
    }

    async function explainScore(callbackQueryId: string, score: { date: DateString; id: string }): Promise<void> {
        const notice = await runInOrder(score.date, async () => {
            const state = await vault.getDiaryTrackingItems(score.date);
            const { messageId } = state;
            const pending = emptyDiaryTrackingItems(state);

            if (messageId === null || !pending.some((item) => item.id === score.id)) {
                return 'This score is no longer available on the reminder';
            }

            const explanation = await vault.getDiaryTrackingItemExplanation(score.id);

            if (explanation === undefined) {
                return 'No explanation is available for this score';
            }

            const message = formatDiaryTrackingItemsMessage(state, explanation);

            await chat.edit(messageId, message);

            return undefined;
        }).catch((error: unknown) => {
            if (isError(error, MESSAGE_TO_EDIT_GONE)) {
                return 'This reminder is no longer available';
            }

            logger.error({
                err: wrapError(error),
                date: score.date,
                id: score.id,
            }, '❌ Failed to show a diary score explanation');

            return 'Could not show the score explanation. Try again.';
        });

        await chat.answerButton(callbackQueryId, notice);
    }

    /** Handles a button of the message; the caller routes only these buttons here. */
    async function pressButton({ id: callbackQueryId, data }: { id: string; data: string | undefined }): Promise<void> {
        const press = parseDiaryTrackingItemButton(data);

        if (press === undefined) {
            await chat.answerButton(callbackQueryId, 'Unknown button');

            return;
        }

        if (press.kind === 'name') {
            await explainScore(callbackQueryId, {
                date: press.date,
                id: press.id,
            });

            return;
        }

        try {
            await runInOrder(press.date, async () => {
                await vault.setDiaryTrackingItem({
                    date: press.date,
                    id: press.id,
                    value: press.value,
                });
                await refresh(press.date);
            });
        } catch (error) {
            logger.error({
                err: wrapError(error),
                date: press.date,
                id: press.id,
            }, '❌ Failed to set a diary tracking item from Telegram');
            const answer = `❌ ${stringifyUnknownError(error)}`.slice(0, MAX_ANSWER_LENGTH);

            await chat.answerButton(callbackQueryId, answer);

            return;
        }

        await chat.answerButton(callbackQueryId, `✅ ${press.value}`);
    }

    return {
        send,
        pressButton,
        /** Called when the daily note of `date` changed, e.g. a score was set in Obsidian. */
        noteChanged: (date: DateString) => runInOrder(date, () => refresh(date)),
    };
}
