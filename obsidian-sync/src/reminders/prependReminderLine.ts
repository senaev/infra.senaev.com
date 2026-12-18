import { mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { withExclusiveFileWrite } from 'senaev-utils/src/files/withExclusiveFileWrite';
import { isNotFoundError } from 'senaev-utils/src/utils/Error/isNotFoundError/isNotFoundError';
import { replaceFileAtomically } from 'senaev-utils/src/utils/fs/atomicFileWrite/atomicFileWrite';

import { insertLines } from '../vault-tools/reminders/reminderFileEdits';
import { REMINDERS_FILE_PATH } from '../vaultPaths';

async function readOrEmpty(path: string): Promise<string> {
    try {
        return await readFile(path, 'utf8');
    } catch (error) {
        if (isNotFoundError(error)) {
            return '';
        }

        throw error;
    }
}

/**
 * Puts `line` at the very top of the reminders file, separated from the rest by a blank line,
 * creating the file (and folders) if needed. It takes the same per-file lock as the vault
 * tools, so it cannot race with obsidian-reminders_create on the same file.
 */
export async function prependReminderLine(line: string): Promise<void> {
    const execution = createCommandExecution();

    await withExclusiveFileWrite({
        path: REMINDERS_FILE_PATH,
        execution,
        run: async () => {
            const remindersDirectory = dirname(REMINDERS_FILE_PATH);

            await mkdir(remindersDirectory, { recursive: true });

            const remindersContent = await readOrEmpty(REMINDERS_FILE_PATH);

            const { content } = insertLines(remindersContent, {
                afterLine: 0,
                blankLinesBefore: 0,
                blankLinesAfter: 1,
                lines: [line],
            });

            await replaceFileAtomically({
                absolutePath: REMINDERS_FILE_PATH,
                content,
                signal: undefined,
            });
        },
    });
}
