import { join } from 'node:path';

import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { readTextFile } from 'senaev-utils/src/files/readTextFile';
import { hashContent } from 'senaev-utils/src/files/contentHash';
import { isReminderPathExcluded } from 'senaev-utils/src/obsidianReminders/dailyReminderList';
import type { ReminderFields } from 'senaev-utils/src/obsidianReminders/reminderLine';
import type { PositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { omitKeys } from 'senaev-utils/src/utils/Object/omitKeys/omitKeys';
import { parallelsLimitPromise } from 'senaev-utils/src/utils/parallelsLimitPromise';

import { isNotePath } from '../access/vaultAccess';
import { type PathError, walkVault } from '../access/walkVault';
import { matchesNoteScope, type NoteScope } from '../noteScope';
import type { VaultToolsConfig } from '../vaultToolsConfig';
import { MAX_FILE_BYTES } from '../access/vaultFiles';

import { findReminderLines, type ReminderLine } from './findReminderLines';

/** How many notes are read at once. */
const PARALLEL_READS = 32 as PositiveInteger;

/** A reminder as the tools return it: where it is, its line as written, and its fields. */
export type VaultReminder = {
    path: string;
    line: number;
    /** The hash of the whole file, for `expectedHash` of the reminder write tools. */
    hash: string;
    raw: string;
    date: ReminderFields['dueDate'];
} & Omit<ReminderFields, 'indentation' | 'blockId' | 'dueDate'>;

export type ReminderParseError = {
    path: string;
    line: number;
    raw: string;
    error: string;
};

export function toVaultReminder(path: string, hash: string, reminderLine: ReminderLine & { reminder: ReminderFields }): VaultReminder {
    const fields = omitKeys(reminderLine.reminder, [
        'indentation',
        'blockId',
        'dueDate',
    ]);

    return {
        path,
        line: reminderLine.line,
        hash,
        raw: reminderLine.raw,
        date: reminderLine.reminder.dueDate,
        ...fields,
    };
}

/** Every reminder of the notes in scope. A reminder line that cannot be read is reported, not listed. */
export async function scanVaultReminders(config: VaultToolsConfig, scope: NoteScope, execution: CommandExecution) {
    const walk = await walkVault(config, scope.folder, execution);
    const paths = walk.files.filter((path) => isNotePath(config, path) && !isReminderPathExcluded(path) && matchesNoteScope(config, scope, path));
    const reminders: VaultReminder[] = [];
    const parseErrors: ReminderParseError[] = [];
    const readErrors: PathError[] = [];

    // One read at a time took about 14 s on a vault of about 3,800 notes, longer than the 5 s that
    // a tool call waits before it answers with a running operation.
    const readNote = async (path: string) => {
        try {
            const absolutePath = join(config.root, path);
            const content = await readTextFile({
                path: absolutePath,
                execution,
                maxBytes: MAX_FILE_BYTES,
            });

            return {
                path,
                content,
            };
        } catch (error) {
            execution.throwIfAborted();

            return {
                path,
                error: stringifyUnknownError(error),
            };
        }
    };
    const readFunctions = paths.map((path) => () => readNote(path));
    const reads = await parallelsLimitPromise(readFunctions, PARALLEL_READS);

    for (const read of reads) {
        const { path } = read;

        if ('error' in read) {
            readErrors.push({
                path,
                message: read.error,
            });
            continue;
        }

        const reminderLines = findReminderLines(read.content);
        const hash = reminderLines.length === 0 ? '' : hashContent(read.content);

        for (const reminderLine of reminderLines) {
            if (reminderLine.parsed.ok) {
                const vaultReminder = toVaultReminder(path, hash, {
                    ...reminderLine,
                    reminder: reminderLine.parsed.reminder,
                });

                reminders.push(vaultReminder);
            } else {
                parseErrors.push({
                    path,
                    line: reminderLine.line,
                    raw: reminderLine.raw,
                    error: reminderLine.parsed.error,
                });
            }
        }
    }

    return {
        reminders,
        parseErrors,
        scannedFiles: paths.length,
        readErrors,
        walkErrors: walk.errors,
    };
}
