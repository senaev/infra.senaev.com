import { previousDays } from 'senaev-utils/src/obsidianDailyNotes/diaryTracking';
import { wrapError } from 'senaev-utils/src/utils/Error/wrapError';

import { logger } from '../logger';

export type DiaryScoresMessageWatch = {
    /** Starts watching the daily note of `date`, which has just got an open message. */
    track: (date: string) => Promise<void>;
    /** Stops watching the daily note of `date`, whose message is gone. */
    untrack: (date: string) => void;
    stop: () => void;
};

/**
 * Watches the daily notes that have an open diary scores message and calls `notifyChanged` when one
 * of them changes, so the message follows the scores set from anywhere, e.g. in Obsidian.
 *
 * It compares the modification time of each note every `intervalMs`, and does not use the vault
 * watcher: a note written by replacing it (Obsidian Sync, the vault tools) stops reporting its edits
 * to an inotify watch. Only today and yesterday are watched, so a message left open does not keep a
 * note watched for ever; after a restart, the notes of those days with a message id are watched again
 * and reported once, so a message missed while the service was down catches up.
 */
export function watchDiaryScoresMessages({
    today, hasOpenMessage, readModifiedAt, notifyChanged, intervalMs,
}: {
    /** Today, `YYYY-MM-DD`, in the owner's time zone. */
    today: () => string;
    /** Whether the daily note of `date` keeps the id of an open message. */
    hasOpenMessage: (date: string) => Promise<boolean>;
    /** The modification time of the daily note of `date`, or `undefined` when there is none. */
    readModifiedAt: (date: string) => Promise<number | undefined>;
    notifyChanged: (date: string) => Promise<void>;
    intervalMs: number;
}): DiaryScoresMessageWatch {
    // The date of each watched daily note and the modification time that cluster-helper last got,
    // `null` until it got one.
    const watched = new Map<string, number | null>();
    let polling = false;

    function watchedDays(): string[] {
        const day = today();

        return [
            ...previousDays(day, 1),
            day,
        ];
    }

    async function track(date: string): Promise<void> {
        const modifiedAt = await readModifiedAt(date);

        if (modifiedAt !== undefined) {
            watched.set(date, modifiedAt);
        }
    }

    async function pollDate(date: string, lastModifiedAt: number | null): Promise<void> {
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
        if (watched.has(date)) {
            watched.set(date, modifiedAt);
        }
    }

    async function poll(): Promise<void> {
        const days = watchedDays();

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
                }, '⚠️ Failed to report a change of the diary scores');
            }
        }
    }

    async function trackOpenMessages(): Promise<void> {
        for (const date of watchedDays()) {
            if (await hasOpenMessage(date)) {
                // The note may have changed while the service was down, or a report may have
                // failed before the restart: the first poll reports the note in any case.
                watched.set(date, null);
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
    }, intervalMs);

    trackOpenMessages().catch((error: unknown) => {
        logger.warn({ err: wrapError(error) }, '⚠️ Failed to find the open diary scores messages');
    });

    return {
        track,
        untrack: (date) => {
            watched.delete(date);
        },
        stop: () => clearInterval(timer),
    };
}
