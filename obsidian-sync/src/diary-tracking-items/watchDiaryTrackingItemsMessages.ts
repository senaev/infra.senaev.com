import { stat } from 'node:fs/promises';
import { join } from 'node:path';

import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { dailyNotePath } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import { previousDays } from 'senaev-utils/src/obsidianDailyNotes/diaryTracking';
import { REMINDERS_TIME_ZONE } from 'senaev-utils/src/obsidianVaultTools/vaultToolLimits';
import { type DateString, todayDateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import type { Milliseconds } from 'senaev-utils/src/types/Time/Milliseconds';
import type { UnixTimeMs } from 'senaev-utils/src/types/Time/UnixTimeMs';
import { isNotFoundError } from 'senaev-utils/src/utils/Error/isNotFoundError/isNotFoundError';
import { wrapError } from 'senaev-utils/src/utils/Error/wrapError';
import { readStatusResponse } from 'senaev-utils/src/utils/http/readStatusResponse/readStatusResponse';
import type { MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';

import { logger } from '../logger';
import type { VaultToolsConfig } from '../vault-tools/vaultToolsConfig';

import { readDiaryTrackingItemsMessageIdOfDay } from './diaryTrackingItems';

/** How often the watched daily notes are checked: a stat of one or two files. */
export const DIARY_TRACKING_ITEMS_POLL_INTERVAL_MS: Milliseconds = 5_000;

export type DiaryTrackingItemsMessageWatch = {
    /** Starts watching the daily note of `date`, which has just got a message. */
    track: (date: DateString) => void;
    stop: () => void;
};

/**
 * Watches the daily notes that have a diary tracking items message and reports each change of one
 * of them to cluster-helper, so the message follows the scores set from anywhere, e.g. in Obsidian.
 *
 * It compares the modification time of each note every `DIARY_TRACKING_ITEMS_POLL_INTERVAL_MS`, and
 * does not use the vault watcher: a note written by replacing it (Obsidian Sync, the vault tools)
 * stops reporting its edits to an inotify watch. The note keeps the message id for good, also after
 * the message is deleted, so only today and yesterday are watched; after a restart, the notes of
 * those days with a message id are watched again and reported once, so a message missed while the
 * service was down catches up.
 */
export function watchDiaryTrackingItemsMessages({ config, clusterHelper }: {
    config: VaultToolsConfig;
    clusterHelper: Pick<MtlsClient, 'fetch'>;
}): DiaryTrackingItemsMessageWatch {
    // The date of each watched daily note and the modification time that cluster-helper last got,
    // `null` until it got one.
    const watched = new Map<DateString, UnixTimeMs | null>();
    let polling = false;

    function watchedDays(): DateString[] {
        const day = todayDateString(REMINDERS_TIME_ZONE);

        return [
            ...previousDays(day, 1),
            day,
        ];
    }

    // The days whose notes are not read yet after the start, to find a message sent before it.
    const undiscovered = new Set(watchedDays());

    async function hasMessage(date: DateString): Promise<boolean> {
        const execution = createCommandExecution();
        const messageId = await readDiaryTrackingItemsMessageIdOfDay({
            config,
            date,
            execution,
        });

        return messageId !== null;
    }

    /** The modification time of the daily note of `date`, or `undefined` when there is none. */
    async function readModifiedAt(date: DateString): Promise<UnixTimeMs | undefined> {
        const path = dailyNotePath(date);
        const absolutePath = join(config.root, path);

        try {
            const stats = await stat(absolutePath);

            return stats.mtimeMs;
        } catch (error) {
            if (isNotFoundError(error)) {
                return undefined;
            }

            throw error;
        }
    }

    async function notifyChanged(date: DateString): Promise<void> {
        const response = await clusterHelper.fetch('/diary-tracking-items/changed', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ date }),
        });

        await readStatusResponse(response);
    }

    /**
     * The note may already be newer than the message: a score set between reading the note and
     * keeping the message id, or a change while the service was down. So the first poll reports
     * the note in any case; a refresh of a message that is up to date changes nothing.
     */
    function track(date: DateString): void {
        watched.set(date, null);
    }

    async function pollDate(date: DateString, lastModifiedAt: UnixTimeMs | null): Promise<void> {
        const modifiedAt = await readModifiedAt(date);

        if (modifiedAt === undefined) {
            watched.delete(date);

            return;
        }

        if (modifiedAt === lastModifiedAt) {
            return;
        }

        await notifyChanged(date);
        // Only after cluster-helper got it: a failed report is sent again on the next poll.
        watched.set(date, modifiedAt);
    }

    /**
     * Finds the messages of the days that were watched before a restart. Each day is checked on its
     * own and checked again on the next poll when its note cannot be read, e.g. a sync left its
     * frontmatter broken for a moment.
     */
    async function discover(days: DateString[]): Promise<void> {
        for (const date of [...undiscovered]) {
            if (!days.includes(date)) {
                undiscovered.delete(date);
                continue;
            }

            try {
                const found = await hasMessage(date);

                undiscovered.delete(date);

                if (found) {
                    track(date);
                }
            } catch (error) {
                logger.warn({
                    err: wrapError(error),
                    date,
                }, '⚠️ Failed to find the diary tracking items message, retrying on the next poll');
            }
        }
    }

    async function poll(): Promise<void> {
        const days = watchedDays();

        await discover(days);

        for (const [
            date,
            lastModifiedAt,
        ] of [...watched]) {
            if (!days.includes(date)) {
                watched.delete(date);
                continue;
            }

            try {
                await pollDate(date, lastModifiedAt);
            } catch (error) {
                logger.warn({
                    err: wrapError(error),
                    date,
                }, '⚠️ Failed to report a change of the diary tracking items');
            }
        }
    }

    const timer = setInterval(() => {
        if (polling) {
            return;
        }

        polling = true;
        void poll().finally(() => {
            polling = false;
        });
    }, DIARY_TRACKING_ITEMS_POLL_INTERVAL_MS);

    return {
        track,
        stop: () => clearInterval(timer),
    };
}
