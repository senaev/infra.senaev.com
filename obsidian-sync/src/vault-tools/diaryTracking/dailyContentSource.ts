import { join } from 'node:path';

import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { readTextFile } from 'senaev-utils/src/files/readTextFile';
import { type ReminderNote, type ReminderSource } from 'senaev-utils/src/obsidianDailyNotes/dailyReminders';
import { definesDailyNoteContent } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import { readDiaryChecks } from 'senaev-utils/src/obsidianDailyNotes/diaryChecks';
import { readDiaryScores } from 'senaev-utils/src/obsidianDailyNotes/diaryScores';
import { type DiaryTrackingItem, diaryTrackingItems } from 'senaev-utils/src/obsidianDailyNotes/diaryTracking';

import { logger } from '../../logger';
import { parseNoteFrontmatter } from '../../markdown/parseNoteFrontmatter';
import { isNotePath } from '../access/vaultAccess';
import { walkVault } from '../access/walkVault';
import type { VaultToolsConfig } from '../vaultToolsConfig';
import { MAX_FILE_BYTES } from '../access/vaultFiles';

/**
 * The notes outside the diary whose frontmatter adds something to a daily note: reminders, diary
 * checks and diary scores. It reads the frontmatter of every note of the vault.
 */
export async function readDailyContentSource(config: VaultToolsConfig, execution: CommandExecution): Promise<ReminderSource> {
    const { files, errors } = await walkVault(config, '', execution);
    const notePaths = files.filter((path) => isNotePath(config, path));
    const notes: ReminderNote[] = [];

    for (const { path } of errors) {
        logger.warn({ path }, 'Could not search folder for daily reminders');
    }

    for (const path of notePaths) {
        if (path.startsWith(`${config.diaryFolder}/`)) {
            continue;
        }

        await execution.checkpoint();
        try {
            const absolutePath = join(config.root, path);
            const content = await readTextFile({
                path: absolutePath,
                execution,
                maxBytes: MAX_FILE_BYTES,
            });
            const frontmatter = parseNoteFrontmatter(content);

            if (frontmatter && definesDailyNoteContent(frontmatter)) {
                notes.push({
                    path,
                    frontmatter,
                });
            }
        } catch {
            execution.throwIfAborted();
            logger.warn({ path }, 'Could not read frontmatter for daily reminders');
        }
    }

    return {
        notes,
        notePaths,
        onInvalidReminder: (path, property) => {
            logger.warn({
                path,
                property,
            }, 'Invalid daily reminder');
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
