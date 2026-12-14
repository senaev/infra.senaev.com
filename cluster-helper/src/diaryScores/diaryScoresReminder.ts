import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { wrapError } from 'senaev-utils/src/utils/Error/wrapError';
import type { InlineKeyboardMarkup } from 'senaev-utils/src/utils/TelegramApi/types';

import { logger } from '../logger';
import type { ObsidianSyncApi } from '../obsidianSyncApi';

import {
    emptyDiaryScores, formatDiaryScoresMessage, parseDiaryScoreButton,
} from './diaryScoresMessage';

type Message = { text: string; replyMarkup: InlineKeyboardMarkup };

/** The owner's chat with the bot, where the message lives. */
export type DiaryScoresChat = {
    send: (message: Message) => Promise<number>;
    edit: (messageId: number, message: Message) => Promise<void>;
    delete: (messageId: number) => Promise<void>;
    /** Answers a button press; `text` shows a short notice. */
    answerButton: (callbackQueryId: string, text: string) => Promise<void>;
};

export type DiaryScoresVault = Pick<ObsidianSyncApi, 'getDiaryScores' | 'setDiaryScore' | 'setDiaryScoresMessage'>;

export type SendDiaryScoresResult = {
    status: 'sent' | 'already_sent' | 'nothing_to_ask';
    date: string;
};

export type DiaryScoresReminder = ReturnType<typeof createDiaryScoresReminder>;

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
 * The evening message that asks for today's empty diary scores, with a button for each value.
 *
 * The daily note keeps the id of the message, so the message is sent once a day and follows the
 * note: each change of the scores, by a button or in Obsidian, edits it, and once every score is
 * set it is deleted. All work on the message of a day runs one at a time, so two quick presses
 * cannot leave it showing an older state.
 */
export function createDiaryScoresReminder({ vault, chat }: { vault: DiaryScoresVault; chat: DiaryScoresChat }) {
    const queues = new Map<string, Promise<unknown>>();

    function runInOrder<T>(date: string, work: () => Promise<T>): Promise<T> {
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

    async function forgetMessage(date: string): Promise<void> {
        await vault.setDiaryScoresMessage({
            date,
            messageId: null,
        });
    }

    /** Brings the message of `date` up to date with its daily note. */
    async function refresh(date: string): Promise<void> {
        const state = await vault.getDiaryScores(date);
        const { messageId } = state;

        if (messageId === null) {
            return;
        }

        if (emptyDiaryScores(state).length === 0) {
            try {
                await chat.delete(messageId);
            } catch (error) {
                // Any other failure keeps the id, so the next change of the note or the next press retries.
                if (!isError(error, MESSAGE_TO_DELETE_GONE)) {
                    throw error;
                }

                logger.warn({
                    err: wrapError(error),
                    date,
                }, '⚠️ The diary scores message was already deleted');
            }

            await forgetMessage(date);
            logger.info({ date }, '✅ Every diary score is set, the message is deleted');

            return;
        }

        const message = formatDiaryScoresMessage(state);

        try {
            await chat.edit(messageId, message);
        } catch (error) {
            if (!isError(error, MESSAGE_TO_EDIT_GONE)) {
                throw error;
            }

            logger.info({ date }, 'The diary scores message was deleted in Telegram, forgetting it');
            await forgetMessage(date);
        }
    }

    /** Sends the message for today's empty scores, unless today already has one or nothing is empty. */
    async function send(): Promise<SendDiaryScoresResult> {
        const { date } = await vault.getDiaryScores(undefined);

        return await runInOrder(date, async () => {
            const state = await vault.getDiaryScores(date);

            if (state.messageId !== null) {
                await refresh(date);

                return {
                    status: 'already_sent',
                    date,
                };
            }

            if (emptyDiaryScores(state).length === 0) {
                return {
                    status: 'nothing_to_ask',
                    date,
                };
            }

            const message = formatDiaryScoresMessage(state);
            const messageId = await chat.send(message);

            try {
                await vault.setDiaryScoresMessage({
                    date,
                    messageId,
                });
            } catch (error) {
                // Without its id in the daily note, nothing would ever edit or delete the message.
                await chat.delete(messageId).catch(() => undefined);
                throw error;
            }

            return {
                status: 'sent',
                date,
            };
        });
    }

    /**
     * Handles a button of the message. Returns `false` for a button of another message, which is
     * left to its own handler.
     */
    async function pressButton({ id: callbackQueryId, data }: { id: string; data: string | undefined }): Promise<boolean> {
        const press = parseDiaryScoreButton(data);

        if (press === undefined) {
            return false;
        }

        if (press.kind === 'name') {
            await chat.answerButton(callbackQueryId, 'Choose a value below');

            return true;
        }

        try {
            await runInOrder(press.date, async () => {
                await vault.setDiaryScore({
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
            }, '❌ Failed to set a diary score from Telegram');
            const answer = `❌ ${stringifyUnknownError(error)}`.slice(0, MAX_ANSWER_LENGTH);

            await chat.answerButton(callbackQueryId, answer);

            return true;
        }

        await chat.answerButton(callbackQueryId, `✅ ${press.value}`);

        return true;
    }

    return {
        send,
        pressButton,
        /** Called when the daily note of `date` changed, e.g. a score was set in Obsidian. */
        noteChanged: (date: string) => runInOrder(date, () => refresh(date)),
    };
}
