import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { hashContent } from 'senaev-utils/src/files/contentHash';
import { assertWritableText } from 'senaev-utils/src/files/readTextFile';

import { readTextIfExists } from '../vault-store/readTextIfExists';
import type { VaultFileManager, VaultWrite } from '../vault-store/VaultFileManager';
import { insertLines } from '../vault-tools/reminders/reminderFileEdits';
import { REMINDERS_FILE_PATH } from '../vaultPaths';

/**
 * Puts `line` at the very top of the reminders file, separated from the rest by a blank line,
 * creating the file (and folders) if needed. Fails with `conflict` or `already_exists`, and writes
 * nothing, when something else changes the file at the same time.
 */
export async function prependReminderLine(files: Pick<VaultFileManager, 'readText' | 'write'>, line: string): Promise<void> {
    const execution = createCommandExecution();
    const existing = await readTextIfExists({
        files,
        path: REMINDERS_FILE_PATH,
        execution,
    });
    const { content: after } = insertLines(existing ?? '', {
        afterLine: 0,
        blankLinesBefore: 0,
        blankLinesAfter: 1,
        lines: [line],
    });

    assertWritableText(after);

    const content = Buffer.from(after);
    const write: VaultWrite = existing === undefined
        ? {
            operation: 'create',
            path: REMINDERS_FILE_PATH,
            content,
        }
        : {
            operation: 'replace',
            path: REMINDERS_FILE_PATH,
            content,
            expectedHash: hashContent(existing),
        };

    await files.write({
        writes: [write],
        execution,
    });
}
