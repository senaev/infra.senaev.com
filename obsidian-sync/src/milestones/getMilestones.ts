import milestonesConfig from 'senaev-utils/src/obsidianMilestones/milestones.json';

import { logger } from '../logger';
import type { VaultFileManager } from '../vault-store/VaultFileManager';

import type { CalendarDay } from './calendarDay';
import { collectMilestones } from './collectMilestones';
import { parseMilestonesConfig } from './milestonesConfig';
import { readVaultNotes } from './readVaultNotes';

/** The milestones of `today` and of the day after it, read from the vault. */
export async function getMilestones(
    files: Pick<VaultFileManager, 'listWithStats' | 'readText'>,
    today: CalendarDay
): Promise<ReturnType<typeof collectMilestones>> {
    const config = parseMilestonesConfig(milestonesConfig);
    const notes = await readVaultNotes(files);

    return collectMilestones(notes, config, today, (note, rule, error) => {
        logger.warn({
            err: error,
            path: note.path,
            rule,
        }, '⚠️ Invalid milestone rule');
    });
}
