import { join } from 'node:path';

import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { readTextFile } from 'senaev-utils/src/files/readTextFile';
import { assertExpectedHash, hashContent } from 'senaev-utils/src/files/contentHash';
import { createFileDiffAsync } from 'senaev-utils/src/files/createFileDiffAsync';
import { updateTextFile } from 'senaev-utils/src/files/updateTextFile';
import { withExclusiveFileWrite } from 'senaev-utils/src/files/withExclusiveFileWrite';
import {
    findReminderFieldsError, serializeReminder, type ReminderFields,
} from 'senaev-utils/src/obsidianReminders/reminderLine';
import { invalidArguments } from 'senaev-utils/src/commands/CommandError';

import { normalizeVaultPath, resolveExistingNote } from '../access/vaultAccess';
import {
    assertReminderInsertPosition, insertLines, readWrittenReminder,
} from '../reminders/reminderFileEdits';
import type { VaultToolsConfig } from '../vaultToolsConfig';

export type RemindersCreateCommandInput = {
    path: string;
    expectedHash: string;
    afterLine: number;
    blankLinesBefore: number;
    blankLinesAfter: number;
    reminder: ReminderFields;
};

/** Writes one new reminder line into an existing note, after the given line. */
export async function remindersCreateCommand(config: VaultToolsConfig, input: RemindersCreateCommandInput, execution: CommandExecution) {
    execution.throwIfAborted();
    const path = normalizeVaultPath(input.path, 'path');
    const {
        expectedHash, afterLine, reminder,
    } = input;
    const fieldsError = findReminderFieldsError(reminder);

    if (fieldsError !== null) {
        throw invalidArguments(fieldsError);
    }

    const lockPath = join(config.root, path);

    return await withExclusiveFileWrite(lockPath, async () => {
        const absolutePath = await resolveExistingNote(config, path, execution);
        // Set by `update`, which runs once inside updateTextFile.
        let reminderLine = 0;

        const { before: original, after: updated } = await updateTextFile({
            absolutePath,
            read: (filePath) => readTextFile(filePath, execution),
            update: (content) => {
                assertExpectedHash(content, expectedHash, 'note');
                assertReminderInsertPosition(content, afterLine);

                const inserted = insertLines(content, {
                    ...input,
                    lines: [serializeReminder(reminder)],
                });

                reminderLine = inserted.firstInsertedLine;

                return inserted.content;
            },
            published: () => execution.changedPath(path),
            execution,
        });
        const diff = await createFileDiffAsync(path, original, updated, execution);

        const hash = hashContent(updated);

        return {
            path,
            hash,
            reminder: readWrittenReminder(path, hash, updated, reminderLine),
            nextOccurrence: null,
            ...diff,
        };
    }, execution);
}

export type RemindersCreateCommandResult = Awaited<ReturnType<typeof remindersCreateCommand>>;
