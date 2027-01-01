import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import milestonesConfig from 'senaev-utils/src/obsidianMilestones/milestones.json';

import { logger } from '../logger';
import { collectVaultMarkdownFiles } from '../telegram-post-sync/collectVaultMarkdownFiles';
import { readFrontmatters } from '../vault-store/readFrontmatters';
import type { VaultFileManager } from '../vault-store/VaultFileManager';

import type { CalendarDay } from './calendarDay';
import { collectMilestones } from './collectMilestones';
import { parseMilestonesConfig } from './milestonesConfig';

/** The milestones of `today` and of the day after it, read from the vault. */
export async function getMilestones(
    files: Pick<VaultFileManager, 'list' | 'readFrontmatter'>,
    today: CalendarDay
): Promise<ReturnType<typeof collectMilestones>> {
    const config = parseMilestonesConfig(milestonesConfig);
    const markdownFiles = await collectVaultMarkdownFiles(files);
    const notes = await readFrontmatters({
        files,
        // Sorted, so the order of the milestones is stable.
        paths: markdownFiles.map(({ path }) => path).sort(),
        execution: createCommandExecution(),
    });

    return collectMilestones(notes, config, today, (note, rule, error) => {
        logger.warn({
            err: error,
            path: note.path,
            rule,
        }, '⚠️ Invalid milestone rule');
    });
}
