import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { hashContent } from 'senaev-utils/src/files/contentHash';
import { isReminderPathExcluded } from 'senaev-utils/src/obsidianReminders/dailyReminderList';
import type { ReminderFields } from 'senaev-utils/src/obsidianReminders/reminderLine';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';

import { readNotes } from '../access/readNotes';
import { isNotePath } from '../access/vaultAccess';
import { walkVault } from '../access/walkVault';
import { matchesNoteScope, type NoteScope } from '../noteScope';
import type { VaultToolsConfig } from '../vaultToolsConfig';

import { findReminderLines, type ReminderLine } from './findReminderLines';

/** A reminder as the tools return it: where it is, its line as written, and its fields. */
export type VaultReminder = {
    path: string;
    line: number;
    /** The hash of the whole file, for `expectedHash` of the reminder write tools. */
    hash: string;
    raw: string;
} & ReminderFields;

export type ReminderParseError = {
    path: string;
    line: number;
    raw: string;
    error: string;
};

export function toVaultReminder(path: string, hash: string, reminderLine: ReminderLine & { reminder: ReminderFields }): VaultReminder {
    return {
        path,
        line: reminderLine.line,
        hash,
        raw: reminderLine.raw,
        ...reminderLine.reminder,
    };
}

function readNoteReminders(path: RelativePath, content: string): { reminders: VaultReminder[]; parseErrors: ReminderParseError[] } {
    const reminders: VaultReminder[] = [];
    const parseErrors: ReminderParseError[] = [];
    const reminderLines = findReminderLines(content);
    const hash = reminderLines.length === 0 ? '' : hashContent(content);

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

    return {
        reminders,
        parseErrors,
    };
}

/** Every reminder of the notes in scope. A reminder line that cannot be read is reported, not listed. */
export async function scanVaultReminders(config: VaultToolsConfig, scope: NoteScope, execution: CommandExecution) {
    const walk = await walkVault(config, scope.folder, execution);
    const paths = walk.files.filter((path) => isNotePath(config, path) && !isReminderPathExcluded(path) && matchesNoteScope(config, scope, path));
    const { results, errors: readErrors } = await readNotes({
        config,
        paths,
        processNote: readNoteReminders,
        execution,
    });

    return {
        reminders: results.flatMap(({ reminders }) => reminders),
        parseErrors: results.flatMap(({ parseErrors }) => parseErrors),
        scannedFiles: paths.length,
        readErrors,
        walkErrors: walk.errors,
    };
}
