import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { type ReminderNote, type ReminderSource } from 'senaev-utils/src/obsidianDailyNotes/dailyReminders';
import { definesDailyNoteContent } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import { readDiaryChecks } from 'senaev-utils/src/obsidianDailyNotes/diaryChecks';
import { readDiaryScores } from 'senaev-utils/src/obsidianDailyNotes/diaryScores';
import { type DiaryTrackingItem, diaryTrackingItems } from 'senaev-utils/src/obsidianDailyNotes/diaryTracking';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';

import { logger } from '../../logger';
import { parseNoteFrontmatter } from '../../markdown/parseNoteFrontmatter';
import { readNotes } from '../access/readNotes';
import { isNotePath } from '../access/vaultAccess';
import { walkVault } from '../access/walkVault';
import type { VaultToolsConfig } from '../vaultToolsConfig';

/** `null` for a note that adds nothing to a daily note. */
function readDailyContentNote(path: RelativePath, content: string): ReminderNote | null {
    try {
        const frontmatter = parseNoteFrontmatter(content);

        if (frontmatter && definesDailyNoteContent(frontmatter)) {
            return {
                path,
                frontmatter,
            };
        }
    } catch {
        logger.warn({ path }, 'Could not read frontmatter for diary checks and scores');
    }

    return null;
}

/**
 * The notes outside the diary whose frontmatter adds something to a daily note: diary checks and
 * diary scores. It reads the frontmatter of every note of the vault.
 */
export async function readDailyContentSource(config: VaultToolsConfig, execution: CommandExecution): Promise<ReminderSource> {
    const { files, errors } = await walkVault(config, '', execution);
    const notePaths = files.filter((path) => isNotePath(config, path) && !path.startsWith(`${config.diaryFolder}/`));

    for (const { path } of errors) {
        logger.warn({ path }, 'Could not search folder for diary checks and scores');
    }

    const { results, errors: readErrors } = await readNotes({
        config,
        paths: notePaths,
        processNote: readDailyContentNote,
        execution,
    });

    for (const { path } of readErrors) {
        logger.warn({ path }, 'Could not read note for diary checks and scores');
    }

    return {
        notes: results.filter((note) => note !== null),
        onInvalidReminder: (path, property) => {
            logger.warn({
                path,
                property,
            }, 'Invalid diary check or score');
        },
    };
}

/** The diary tracking items (checks and scores) that the notes of `source` define. */
export function readTrackingItems(source: ReminderSource): DiaryTrackingItem[] {
    const onInvalid = (path: string, property: string) => {
        logger.warn({
            path,
            property,
        }, 'Invalid diary tracking item');
    };

    const checks = readDiaryChecks(source.notes, onInvalid);
    const scores = readDiaryScores(source.notes, onInvalid);

    return diaryTrackingItems(checks, scores);
}
