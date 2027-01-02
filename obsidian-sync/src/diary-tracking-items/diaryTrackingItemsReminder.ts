import type { DiaryTrackingValue } from 'senaev-utils/src/obsidianDailyNotes/diaryTracking';
import type {
    DiaryTrackingItemExplanation, DiaryTrackingItemsState,
} from 'senaev-utils/src/obsidianDailyNotes/diaryTrackingItemsMessage';
import type { PositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import type { DateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import type { InlineKeyboardMarkup } from 'senaev-utils/src/utils/TelegramApi/types';

import { logger } from '../logger';

import {
    emptyDiaryTrackingItems, formatDiaryTrackingItemsMessage, formatDiaryTrackingValue,
    parseDiaryTrackingItemButton,
} from './diaryTrackingItemsMessage';

type Message = { text: string; replyMarkup: InlineKeyboardMarkup };

export type DiaryTrackingItemsChat = {
    send: (message: Message) => Promise<PositiveInteger>;
    edit: (messageId: PositiveInteger, message: Message) => Promise<void>;
    delete: (messageId: PositiveInteger) => Promise<void>;
    answerButton: (callbackQueryId: string, text: string | undefined) => Promise<void>;
};

export type DiaryTrackingItemsVault = {
    createMissingDailyNote: (date: DateString) => Promise<void>;
    getDiaryTrackingItems: (input: { date: DateString; person: string }) => Promise<DiaryTrackingItemsState>;
    getDiaryTrackingItemExplanation: (id: string) => Promise<DiaryTrackingItemExplanation | undefined>;
    setDiaryTrackingItem: (input: { date: DateString; id: string; value: DiaryTrackingValue }) => Promise<void>;
    setDiaryTrackingItemsMessage: (input: { date: DateString; person: string; messageId: PositiveInteger }) => Promise<void>;
};

type Recipient = { person: string; chat: DiaryTrackingItemsChat };

type SendStatus = 'sent' | 'already_sent' | 'nothing_to_ask' | 'failed';

export type DiaryTrackingItemsReminder = ReturnType<typeof createDiaryTrackingItemsReminder>;

const MESSAGE_TO_EDIT_GONE = 'message to edit not found';

function isMessageGone(error: unknown): boolean {
    return stringifyUnknownError(error).toLowerCase().includes(MESSAGE_TO_EDIT_GONE);
}

/** Sends and updates the evening reminder for each recipient. All writes for a day share one queue. */
export function createDiaryTrackingItemsReminder(vault: DiaryTrackingItemsVault) {
    const queues = new Map<DateString, Promise<unknown>>();

    function runInOrder<T>(date: DateString, work: () => Promise<T>): Promise<T> {
        const previous = queues.get(date) ?? Promise.resolve();
        const result = previous.then(work);
        const settled = result.catch(() => undefined);

        queues.set(date, settled);
        void settled.then(() => {
            if (queues.get(date) === settled) {
                queues.delete(date);
            }
        });

        return result;
    }

    async function refresh(state: DiaryTrackingItemsState, chat: DiaryTrackingItemsChat): Promise<void> {
        if (state.messageId === null) {
            return;
        }

        try {
            const message = formatDiaryTrackingItemsMessage(state, undefined);

            await chat.edit(state.messageId, message);
        } catch (error) {
            // A reminder that the owner deleted stays deleted.
            if (!isMessageGone(error)) {
                throw error;
            }
        }
    }

    async function sendMessage(date: DateString, { person, chat }: Recipient): Promise<SendStatus> {
        const state = await vault.getDiaryTrackingItems({
            date,
            person,
        });

        if (state.messageId !== null) {
            await refresh(state, chat);

            return 'already_sent';
        }

        if (emptyDiaryTrackingItems(state).length === 0) {
            return 'nothing_to_ask';
        }

        const message = formatDiaryTrackingItemsMessage(state, undefined);
        const messageId = await chat.send(message);

        try {
            await vault.setDiaryTrackingItemsMessage({
                date,
                person,
                messageId,
            });
        } catch (error) {
            // Delete only if we can confirm the note did not keep the ID.
            const current = await vault.getDiaryTrackingItems({
                date,
                person,
            }).catch(() => undefined);

            if (current?.messageId === messageId) {
                return 'sent';
            }

            if (current !== undefined) {
                await chat.delete(messageId).catch(() => undefined);
            }

            throw error;
        }

        return 'sent';
    }

    function send(date: DateString, recipients: readonly Recipient[]): Promise<SendStatus[]> {
        return runInOrder(date, async () => {
            await vault.createMissingDailyNote(date);
            const results: SendStatus[] = [];

            for (const recipient of recipients) {
                try {
                    const result = await sendMessage(date, recipient);

                    results.push(result);
                } catch {
                    logger.error({ date }, '❌ Failed to send a diary tracking reminder');
                    results.push('failed');
                }
            }

            return results;
        });
    }

    async function pressButton({
        id, data, messageId, recipient,
    }: {
        id: string; data: string | undefined; messageId: PositiveInteger; recipient: Recipient;
    }): Promise<void> {
        const { person, chat } = recipient;
        const press = parseDiaryTrackingItemButton(data, person);

        if (press === undefined) {
            await chat.answerButton(id, 'Unknown button');

            return;
        }

        const notice = await runInOrder(press.date, async () => {
            const state = await vault.getDiaryTrackingItems({
                date: press.date,
                person,
            });
            const item = state.items.find((candidate) => candidate.id === press.id);

            if (state.messageId !== messageId || item === undefined) {
                return 'This item is no longer available on the reminder';
            }

            if (press.kind === 'value') {
                await vault.setDiaryTrackingItem({
                    date: press.date,
                    id: press.id,
                    value: press.value,
                });
                const updated = await vault.getDiaryTrackingItems({
                    date: press.date,
                    person,
                });

                await refresh(updated, chat);

                return formatDiaryTrackingValue(press.value);
            }

            if (item.value !== null) {
                await refresh(state, chat);

                return 'This item is already set';
            }

            const explanation = await vault.getDiaryTrackingItemExplanation(press.id);

            if (explanation === undefined) {
                return 'No explanation is available for this item';
            }

            const message = formatDiaryTrackingItemsMessage(state, explanation);

            await chat.edit(messageId, message);

            return undefined;
        }).catch((error: unknown) => {
            if (isMessageGone(error)) {
                return 'This reminder is no longer available';
            }

            logger.error({
                date: press.date,
                kind: press.kind,
            }, '❌ Failed to handle a diary tracking button');

            return 'Could not complete the button action. Try again.';
        });

        await chat.answerButton(id, notice);
    }

    return {
        send,
        pressButton,
        noteChanged: (date: DateString, { person, chat }: Recipient) => runInOrder(date, async () => {
            const state = await vault.getDiaryTrackingItems({
                date,
                person,
            });

            await refresh(state, chat);
        }),
    };
}
