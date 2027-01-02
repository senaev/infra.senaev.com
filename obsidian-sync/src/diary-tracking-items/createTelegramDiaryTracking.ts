import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { isPositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import type { DateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import { isNonEmptyString } from 'senaev-utils/src/utils/String/NonEmptyString/NonEmptyString';
import { pollTelegramMessages } from 'senaev-utils/src/utils/TelegramApi/pollTelegramMessages';
import type { TelegramCallbackQuery } from 'senaev-utils/src/utils/TelegramApi/types';

import { createMissingDailyNote } from '../daily-notes/createMissingDailyNote';
import { logger } from '../logger';
import type { VaultStore } from '../vault-store/VaultStore';
import { createVaultToolsConfig } from '../vault-tools/vaultToolsConfig';

import {
    readDiaryTrackingItemExplanation, readDiaryTrackingItemsState, setDiaryTrackingItem, setDiaryTrackingItemsMessageId,
} from './diaryTrackingItems';
import { answerDiaryTrackingButton, createDiaryTrackingItemsChat } from './diaryTrackingItemsChat';
import { createDiaryTrackingItemsReminder } from './diaryTrackingItemsReminder';
import { type DiaryTrackingRecipient, readDiaryTrackingRecipients } from './readDiaryTrackingRecipients';
import { watchDiaryTrackingItemsMessages } from './watchDiaryTrackingItemsMessages';

export function createTelegramDiaryTracking({ store, token }: {
    store: Pick<VaultStore, 'createFileManagerForSource' | 'onChange'>; token: string;
}) {
    const files = store.createFileManagerForSource('diary');
    const config = createVaultToolsConfig(files);
    const reminder = createDiaryTrackingItemsReminder({
        createMissingDailyNote: async (date) => {
            await createMissingDailyNote({
                config,
                date,
                execution: createCommandExecution(),
            });
        },
        getDiaryTrackingItems: (input) => readDiaryTrackingItemsState({
            ...input,
            config,
            execution: createCommandExecution(),
        }),
        getDiaryTrackingItemExplanation: async (id) => {
            const result = await readDiaryTrackingItemExplanation({
                config,
                id,
                execution: createCommandExecution(),
            });

            return result?.explanation;
        },
        setDiaryTrackingItem: (input) => setDiaryTrackingItem({
            ...input,
            config,
            execution: createCommandExecution(),
        }),
        setDiaryTrackingItemsMessage: (input) => setDiaryTrackingItemsMessageId({
            ...input,
            config,
            execution: createCommandExecution(),
        }),
    });

    function destination({ person, chatId }: DiaryTrackingRecipient) {
        return {
            person,
            chat: createDiaryTrackingItemsChat({
                chatId: String(chatId),
                token,
            }),
        };
    }

    async function send(date: DateString) {
        const recipients = await readDiaryTrackingRecipients(config);

        if (recipients.length !== 2) {
            throw new Error('Expected two diary tracking Telegram bindings');
        }

        const destinations = recipients.map(destination);

        return await reminder.send(date, destinations);
    }

    async function handleCallback({
        id, data, message, from,
    }: TelegramCallbackQuery): Promise<void> {
        if (!isNonEmptyString(id)) {
            return;
        }

        const messageId = message?.message_id;

        if (isPositiveInteger(messageId) && isNonEmptyString(data)) {
            const recipients = await readDiaryTrackingRecipients(config).catch(() => undefined);

            if (recipients === undefined) {
                logger.warn('⚠️ Could not read the diary tracking Telegram bindings');
                await answerDiaryTrackingButton({
                    token,
                    callbackQueryId: id,
                    text: 'Diary tracking is unavailable',
                });

                return;
            }

            const recipient = recipients.find(({ chatId, userId }) => chatId === message?.chat?.id && userId === from?.id);

            if (recipient !== undefined) {
                await reminder.pressButton({
                    id,
                    data,
                    messageId,
                    recipient: destination(recipient),
                });

                return;
            }
        }

        await answerDiaryTrackingButton({
            token,
            callbackQueryId: id,
            text: 'This reminder is unavailable to you',
        });
    }

    async function noteChanged(date: DateString, people: readonly string[]): Promise<void> {
        const recipients = await readDiaryTrackingRecipients(config);
        const updates = recipients.filter(({ person }) => people.includes(person)).map((recipient) => {
            const target = destination(recipient);

            return reminder.noteChanged(date, target);
        });
        const outcomes = await Promise.allSettled(updates);

        if (outcomes.some(({ status }) => status === 'rejected')) {
            throw new Error('Could not refresh a diary tracking reminder');
        }
    }

    function start() {
        const controller = new AbortController();
        const watch = watchDiaryTrackingItemsMessages({
            store,
            noteChanged,
        });

        void pollTelegramMessages({
            token,
            signal: controller.signal,
            onMessage: () => Promise.resolve(),
            onCallbackQuery: (callback) => controller.signal.aborted ? Promise.resolve() : handleCallback(callback),
            onError: () => logger.warn('⚠️ Diary tracking Telegram polling failed'),
        });

        return () => {
            controller.abort();
            watch.stop();
        };
    }

    return {
        send,
        start,
    };
}
