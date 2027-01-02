import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { dailyDateFromPath } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import { previousDays } from 'senaev-utils/src/obsidianDailyNotes/diaryTracking';
import { REMINDERS_TIME_ZONE } from 'senaev-utils/src/obsidianVaultTools/vaultToolLimits';
import { type DateString, todayDateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import type { Milliseconds } from 'senaev-utils/src/types/Time/Milliseconds';

import { logger } from '../logger';
import type { VaultStore } from '../vault-store/VaultStore';
import { createVaultToolsConfig } from '../vault-tools/vaultToolsConfig';

import { readDiaryTrackingItemsMessagePeopleOfDay } from './diaryTrackingItems';

export const DIARY_TRACKING_ITEMS_RETRY_DELAY_MS: Milliseconds = 5_000;

/**
 * Refreshes the reminder messages when a daily note changes through the vault store.
 *
 * The notes of today and yesterday are also reported once at the start, so a change missed while the
 * service was down catches up. A report of a message that is up to date changes nothing.
 */
export function watchDiaryTrackingItemsMessages({ store, noteChanged }: {
    store: Pick<VaultStore, 'createFileManagerForSource' | 'onChange'>;
    noteChanged: (date: DateString, people: readonly string[]) => Promise<void>;
}): { stop: () => void } {
    const files = store.createFileManagerForSource('diary');
    const config = createVaultToolsConfig(files);
    const today = todayDateString(REMINDERS_TIME_ZONE);
    const changedDays = new Set([
        ...previousDays(today, 1),
        today,
    ]);
    let reporting = false;
    let stopped = false;
    let retryTimer: NodeJS.Timeout | undefined;

    async function reportDay(date: DateString): Promise<void> {
        const people = await readDiaryTrackingItemsMessagePeopleOfDay({
            config,
            date,
            execution: createCommandExecution(),
        });

        if (people.length > 0) {
            await noteChanged(date, people);
        }
    }

    async function reportChangedDays(): Promise<void> {
        if (reporting) {
            return;
        }

        reporting = true;
        clearTimeout(retryTimer);
        const failedDays: DateString[] = [];

        // The loop also visits a day that changes while it runs.
        for (const date of changedDays) {
            changedDays.delete(date);

            try {
                await reportDay(date);
            } catch {
                failedDays.push(date);
                logger.warn({
                    date,
                }, '⚠️ Failed to report a change of the diary tracking items');
            }
        }

        reporting = false;

        if (stopped || failedDays.length === 0) {
            return;
        }

        failedDays.forEach((date) => changedDays.add(date));
        retryTimer = setTimeout(() => {
            void reportChangedDays();
        }, DIARY_TRACKING_ITEMS_RETRY_DELAY_MS);
    }

    const stopListening = store.onChange(({ path }) => {
        const date = dailyDateFromPath(path);

        if (date !== null) {
            changedDays.add(date);
            void reportChangedDays();
        }
    });

    void reportChangedDays();

    return {
        stop: () => {
            stopped = true;
            stopListening();
            clearTimeout(retryTimer);
            changedDays.clear();
        },
    };
}
