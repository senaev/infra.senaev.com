import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { readTextFile } from 'senaev-utils/src/files/readTextFile';
import { dailyNotePath } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import {
    DIARY_TRACKING_LOOKBACK_DAYS,
    type DiaryPartOfDay,
    type DiaryTrackingItem,
    diaryPartOfDay,
    isAskedToday,
    localTime,
    previousDays,
    unsetDiaryTrackingItems,
} from 'senaev-utils/src/obsidianDailyNotes/diaryTracking';
import { todayIsoDay } from 'senaev-utils/src/obsidianReminders/isoDay';
import { REMINDERS_TIME_ZONE } from 'senaev-utils/src/obsidianVaultTools/vaultToolLimits';

import { logger } from '../../logger';
import { parseNoteFrontmatter } from '../../markdown/parseNoteFrontmatter';
import type { VaultToolsConfig } from '../vaultToolsConfig';
import { MAX_FILE_BYTES } from '../access/vaultFiles';

import { findExistingNote } from './findExistingNote';

export type OpenTrackingDay = {
    date: string;
    path: string;
    items: DiaryTrackingItem[];
};

export type OpenTracking = {
    /** The owner's local time, `YYYY-MM-DDTHH:mm` in Europe/Madrid. */
    now: string;
    partOfDay: DiaryPartOfDay;
    /** The days with empty items, oldest first. Today has only the items asked about at `partOfDay`. */
    days: OpenTrackingDay[];
};

/**
 * The frontmatter of the note at `path`, or `undefined` when there is no such note, it has none or
 * it cannot be read. A broken note is skipped, so it never fails the `diary_append` that asks.
 */
async function readDailyFrontmatter(config: VaultToolsConfig, path: string, execution: CommandExecution) {
    try {
        const absolutePath = await findExistingNote(config, path, execution);

        if (absolutePath === undefined) {
            return undefined;
        }

        const content = await readTextFile({
            path: absolutePath,
            execution,
            maxBytes: MAX_FILE_BYTES,
        });

        return parseNoteFrontmatter(content) ?? undefined;
    } catch {
        execution.throwIfAborted();
        logger.warn({ path }, 'Could not read frontmatter for diary tracking');

        return undefined;
    }
}

/**
 * The empty tracking items of today and of the days before it, `DIARY_TRACKING_LOOKBACK_DAYS` of
 * them, and of `extraDates` (e.g. the days that the diary records were about). Future days and days
 * without a daily note are left out.
 */
export async function readOpenTracking(
    config: VaultToolsConfig,
    items: readonly DiaryTrackingItem[],
    extraDates: readonly string[],
    execution: CommandExecution
): Promise<OpenTracking> {
    const now = new Date();
    const today = todayIsoDay(REMINDERS_TIME_ZONE, now);
    const { hour, time } = localTime(REMINDERS_TIME_ZONE, now);
    const partOfDay = diaryPartOfDay(hour);
    const dates = [
        ...new Set([
            ...previousDays(today, DIARY_TRACKING_LOOKBACK_DAYS),
            today,
            ...extraDates,
        ]),
    ].filter((date) => date <= today).sort();
    const days: OpenTrackingDay[] = [];

    for (const date of dates) {
        await execution.checkpoint();
        const path = dailyNotePath(date);
        const frontmatter = await readDailyFrontmatter(config, path, execution);

        if (frontmatter === undefined) {
            continue;
        }

        const unset = unsetDiaryTrackingItems(items, frontmatter);
        const open = date === today ? unset.filter((item) => isAskedToday(item, partOfDay)) : unset;

        if (open.length > 0) {
            days.push({
                date,
                path,
                items: open,
            });
        }
    }

    return {
        now: time,
        partOfDay,
        days,
    };
}
