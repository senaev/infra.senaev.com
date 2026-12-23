import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { assertWritableText } from 'senaev-utils/src/files/readTextFile';

import { createOrReplaceFile } from '../vault-store/createOrReplaceFile';
import { readTextIfExists } from '../vault-store/readTextIfExists';
import type { VaultFileManager } from '../vault-store/VaultFileManager';
import { insertLines } from '../vault-tools/reminders/reminderFileEdits';
import { REMINDERS_FILE_PATH } from '../vaultPaths';

/**
 * Puts `line` at the very top of the reminders file, separated from the rest by a blank line,
 * creating the file (and folders) if needed. Fails with `conflict` or `already_exists`, and writes
 * nothing, when something else changes the file at the same time.
 */
export async function prependReminderLine(files: Pick<VaultFileManager, 'readText' | 'write'>, line: string): Promise<void> {
    const execution = createCommandExecution();
    const existingText = await readTextIfExists({
        files,
        path: REMINDERS_FILE_PATH,
        execution,
    });
    const { content: newText } = insertLines(existingText ?? '', {
        afterLine: 0,
        blankLinesBefore: 0,
        blankLinesAfter: 1,
        lines: [line],
    });

    assertWritableText(newText);

    const write = createOrReplaceFile({
        path: REMINDERS_FILE_PATH,
        existingText,
        newText,
    });

    await files.write({
        writes: [write],
        execution,
    });
}
