import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { type ReminderSource } from 'senaev-utils/src/obsidianDailyNotes/dailyReminders';
import { definesDailyNoteContent } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import { readDiaryChecks } from 'senaev-utils/src/obsidianDailyNotes/diaryChecks';
import { readDiaryScores } from 'senaev-utils/src/obsidianDailyNotes/diaryScores';
import { type DiaryTrackingItem, diaryTrackingItems } from 'senaev-utils/src/obsidianDailyNotes/diaryTracking';

import { logger } from '../../logger';
import { readFrontmatters } from '../../vault-store/readFrontmatters';
import { isNotePath } from '../access/vaultAccess';
import { walkVault } from '../access/walkVault';
import type { VaultToolsConfig } from '../vaultToolsConfig';

/** The notes outside the diary whose frontmatter adds something to a daily note: diary checks and diary scores. */
export async function readDailyContentSource(config: VaultToolsConfig, execution: CommandExecution): Promise<ReminderSource> {
    const files = await walkVault(config, '', execution);
    const notePaths = files.filter((path) => isNotePath(config, path) && !path.startsWith(`${config.diaryFolder}/`));
    const notes = await readFrontmatters({
        files: config.files,
        paths: notePaths,
        execution,
    });

    return {
        notes: notes.filter(({ frontmatter }) => definesDailyNoteContent(frontmatter)),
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
