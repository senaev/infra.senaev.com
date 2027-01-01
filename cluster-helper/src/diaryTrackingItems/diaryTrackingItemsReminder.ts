import type { PositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import type { DateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { wrapError } from 'senaev-utils/src/utils/Error/wrapError';
import type { InlineKeyboardMarkup } from 'senaev-utils/src/utils/TelegramApi/types';
import { DIARY_TRACKING_DEFAULT_PERSON } from 'senaev-utils/src/obsidianDailyNotes/diaryTrackingSettings';

import { logger } from '../logger';
import type { ObsidianSyncApi } from '../obsidianSyncApi';

import {
    diaryTrackingItemButtonDate, emptyDiaryTrackingItems, formatDiaryTrackingItemsMessage, formatDiaryTrackingValue,
    parseDiaryTrackingItemButton,
} from './diaryTrackingItemsMessage';

type Message = { text: string; replyMarkup: InlineKeyboardMarkup };

/** The group chat of the person, where the message lives. */
export type DiaryTrackingItemsChat = {
    send: (message: Message) => Promise<PositiveInteger>;
    edit: (messageId: PositiveInteger, message: Message) => Promise<void>;
    delete: (messageId: PositiveInteger) => Promise<void>;
    /** Answers a button press; `text` shows a short notice. */
    answerButton: (callbackQueryId: string, text: string | undefined) => Promise<void>;
};

export type DiaryTrackingItemsVault = Pick<
    ObsidianSyncApi,
    | 'createMissingDailyNote' | 'getDiaryTrackingItems' | 'getDiaryTrackingItemExplanation' | 'setDiaryTrackingItem'
    | 'setDiaryTrackingItemsMessage'
>;

export type SendDiaryTrackingItemsResult = {
    status: 'sent' | 'already_sent' | 'nothing_to_ask';
    date: DateString;
};

export type DiaryTrackingItemsReminder = ReturnType<typeof createDiaryTrackingItemsReminder>;

/** Telegram's answer to an edit of a message that is already gone, e.g. deleted by the owner. */
const MESSAGE_TO_EDIT_GONE = 'message to edit not found';

function isError(error: unknown, description: string): boolean {
    const text = stringifyUnknownError(error).toLowerCase();

    return text.includes(description);
}

/** Telegram shows at most 200 characters in the answer to a button press. */
const MAX_ANSWER_LENGTH = 200;

/**
 * The evening message with today's diary checks and scores: an empty item has a button for each value,
 * a set item has one button that shows its value and clears it.
 *
 * The daily note keeps the id of the message, so the message is sent once a day and follows the
 * note: each change of the items, by a button or in Obsidian, edits it. It stays in the chat when
 * every item is set. All work on the message of a day runs one at a time, so two quick presses
 * cannot leave it showing an older state.
 */
export function createDiaryTrackingItemsReminder({
    vault,
    chat,
    personTelegramUserId,
}: {
    vault: DiaryTrackingItemsVault;
    chat: DiaryTrackingItemsChat;
    /** The Telegram user of the person; a press of anyone else in the chat sets nothing. */
    personTelegramUserId: number;
}) {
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
     * good, so a message that the owner deleted stays deleted.
     */
    async function refresh(date: DateString): Promise<void> {
        const state = await vault.getDiaryTrackingItems(date);
        const { messageId } = state;

        if (messageId === null) {
            return;
        }

        const message = formatDiaryTrackingItemsMessage(state, undefined);

        try {
            await chat.edit(messageId, message);
        } catch (error) {
            // Any other failure is thrown, so the next change of the note or the next press retries.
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

    /**
     * Sends the message for the items of `date`, unless the day already has one or nothing is empty.
     * A day without a daily note gets one first, from the template, so its items are asked too.
     */
    async function send(date: DateString): Promise<SendDiaryTrackingItemsResult> {
        return await runInOrder(date, async () => {
            await vault.createMissingDailyNote(date);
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
                // note surely does not have its id: without it nothing would ever edit the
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

    async function explainItem(callbackQueryId: string, pressed: { date: DateString; id: string }): Promise<void> {
        const notice = await runInOrder(pressed.date, async () => {
            const state = await vault.getDiaryTrackingItems(pressed.date);
            const { messageId } = state;
            const item = state.items.find(({ id }) => id === pressed.id);

            if (messageId === null || item === undefined) {
                return 'This item is no longer available on the reminder';
            }

            // The pressed keyboard was older than the note, e.g. the item was just set in Obsidian.
            if (item.value !== null) {
                await refresh(pressed.date);

                return 'This item is already set';
            }

            const explanation = await vault.getDiaryTrackingItemExplanation(pressed.id);

            if (explanation === undefined) {
                return 'No explanation is available for this item';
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
                date: pressed.date,
                id: pressed.id,
            }, '❌ Failed to show a diary tracking item explanation');

            return 'Could not show the explanation. Try again.';
        });

        await chat.answerButton(callbackQueryId, notice);
    }

    /** Handles a button of the message; the caller routes only these buttons here. */
    async function pressButton({
        id: callbackQueryId,
        data,
        userId,
    }: {
        id: string;
        data: string | undefined;
        userId: number;
    }): Promise<void> {
        if (userId !== personTelegramUserId) {
            await chat.answerButton(callbackQueryId, 'Only the owner of these items can set them');

            return;
        }

        // The chat of the default person: its presses set the items of that person.
        const press = parseDiaryTrackingItemButton(data, DIARY_TRACKING_DEFAULT_PERSON);

        if (press === undefined) {
            const date = data === undefined ? undefined : diaryTrackingItemButtonDate(data);

            if (date === undefined) {
                await chat.answerButton(callbackQueryId, 'Unknown button');

                return;
            }

            // A keyboard drawn by an older version, whose button data has changed since: draw it again.
            const notice = await runInOrder(date, () => refresh(date)).then(
                () => 'This reminder was outdated and is updated now. Press the button again.',
                (error: unknown) => {
                    logger.error({
                        err: wrapError(error),
                        date,
                    }, '❌ Failed to update an outdated diary tracking items message');

                    return 'Unknown button';
                }
            );

            await chat.answerButton(callbackQueryId, notice);

            return;
        }

        if (press.kind === 'name') {
            await explainItem(callbackQueryId, {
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

        const notice = formatDiaryTrackingValue(press.value);

        await chat.answerButton(callbackQueryId, notice);
    }

    return {
        send,
        pressButton,
        /** Called when the daily note of `date` changed, e.g. a score was set in Obsidian. */
        noteChanged: (date: DateString) => runInOrder(date, () => refresh(date)),
    };
}
