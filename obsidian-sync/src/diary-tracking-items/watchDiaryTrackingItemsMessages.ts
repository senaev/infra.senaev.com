import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { dailyNotePath } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import { previousDays } from 'senaev-utils/src/obsidianDailyNotes/diaryTracking';
import { REMINDERS_TIME_ZONE } from 'senaev-utils/src/obsidianVaultTools/vaultToolLimits';
import { type DateString, todayDateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import type { Milliseconds } from 'senaev-utils/src/types/Time/Milliseconds';
import { wrapError } from 'senaev-utils/src/utils/Error/wrapError';
import { readStatusResponse } from 'senaev-utils/src/utils/http/readStatusResponse/readStatusResponse';
import type { MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';

import { logger } from '../logger';
import type { VaultStore } from '../vault-store/VaultStore';
import { createVaultToolsConfig } from '../vault-tools/vaultToolsConfig';

import { readDiaryTrackingItemsMessagePeopleOfDay } from './diaryTrackingItems';

export const DIARY_TRACKING_ITEMS_RETRY_DELAY_MS: Milliseconds = 5_000;

/** The note keeps the message id for good, so only today and yesterday are watched. */
function watchedDays(): DateString[] {
    const day = todayDateString(REMINDERS_TIME_ZONE);

    return [
        ...previousDays(day, 1),
        day,
    ];
}

/**
 * Reports each change of a daily note that has a diary tracking items message to cluster-helper, once
 * for each person with a message, so the message follows the scores set from anywhere, e.g. in Obsidian.
 *
 * The notes of today and yesterday are also reported once at the start, so a change missed while the
 * service was down catches up. A report of a message that is up to date changes nothing.
 */
export function watchDiaryTrackingItemsMessages({ store, clusterHelper }: {
    store: Pick<VaultStore, 'createFileManagerForSource' | 'onChange'>;
    clusterHelper: Pick<MtlsClient, 'fetch'>;
}): { stop: () => void } {
    const files = store.createFileManagerForSource('diary');
    const config = createVaultToolsConfig(files);
    const changedDays = new Set(watchedDays());
    let reporting = false;
    let stopped = false;
    let retryTimer: NodeJS.Timeout | undefined;

    async function reportDay(date: DateString): Promise<void> {
        const people = await readDiaryTrackingItemsMessagePeopleOfDay({
            config,
            date,
            execution: createCommandExecution(),
        });

        // Each person apart, so a failed report does not hold back the others; the day is reported again
        // when any failed, and a report of a message that is up to date changes nothing.
        const reports = people.map(async (person) => {
            const response = await clusterHelper.fetch('/diary-tracking-items/changed', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    date,
                    person,
                }),
            });

            await readStatusResponse(response);
        });
        const outcomes = await Promise.allSettled(reports);
        const failure = outcomes.find((outcome) => outcome.status === 'rejected');

        if (failure !== undefined) {
            throw failure.reason;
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

            if (!watchedDays().includes(date)) {
                continue;
            }

            try {
                await reportDay(date);
            } catch (error) {
                failedDays.push(date);
                logger.warn({
                    err: wrapError(error),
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
        const date = watchedDays().find((day) => dailyNotePath(day) === path);

        if (date !== undefined) {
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
