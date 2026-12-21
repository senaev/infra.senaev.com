import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { assertExpectedHash, hashContent } from 'senaev-utils/src/files/contentHash';
import { createFileDiffAsync } from 'senaev-utils/src/files/createFileDiffAsync';
import { updateTextFileExclusively } from 'senaev-utils/src/files/updateTextFileExclusively';
import { todayDateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import { getReminderEndLine } from 'senaev-utils/src/obsidianReminders/getReminderEndLine';
import {
    findReminderFieldsError, parseReminderLine, serializeReminder, type ReminderFields,
} from 'senaev-utils/src/obsidianReminders/reminderLine';
import { applyReminderFieldChanges, createNextReminderOccurrenceOnCompletion } from 'senaev-utils/src/obsidianReminders/reminderStatusChange';
import { REMINDERS_TIME_ZONE } from 'senaev-utils/src/obsidianVaultTools/vaultToolLimits';
import { CommandError, invalidArguments } from 'senaev-utils/src/commands/CommandError';

import { normalizeVaultPath, resolveExistingNote } from '../access/vaultAccess';
import { findRawBlocks, isLineInRawBlock } from '../markdown/rawBlocks';
import {
    countLines, getLine, insertLines, readWrittenReminder, replaceLine,
} from '../reminders/reminderFileEdits';
import type { VaultToolsConfig } from '../vaultToolsConfig';

export type RemindersUpdateCommandInput = {
    path: string;
    line: number;
    expectedHash: string;
    changes: Partial<ReminderFields>;
};

function readEditableReminder(content: string, line: number): ReminderFields {
    const raw = getLine(content, line);

    if (raw === undefined) {
        throw invalidArguments(`Line ${line} does not exist: the note has ${countLines(content)} lines`);
    }

    const parsed = parseReminderLine(raw);
    const rawBlocks = parsed === null ? [] : findRawBlocks(content);

    if (parsed === null || isLineInRawBlock(rawBlocks, line)) {
        throw new CommandError('invalid_arguments', `Line ${line} is not a reminder`, { actual: raw });
    }

    if (!parsed.ok) {
        throw new CommandError('invalid_arguments', `The reminder on line ${line} cannot be read: ${parsed.error}`, { actual: raw });
    }

    return parsed.reminder;
}

/** Changes one reminder. Completing a recurring reminder inserts the next one after its list item. */
export async function remindersUpdateCommand(config: VaultToolsConfig, input: RemindersUpdateCommandInput, execution: CommandExecution) {
    execution.throwIfAborted();
    const path = normalizeVaultPath(input.path, 'path');
    const {
        line, expectedHash, changes,
    } = input;

    const absolutePath = await resolveExistingNote(config, path, execution);
    // Set by `update`, which runs once inside updateTextFileExclusively.
    let nextOccurrenceLine: number | null = null;

    const { before: original, after: updated } = await updateTextFileExclusively({
        absolutePath,
        update: (content) => {
            assertExpectedHash(content, expectedHash, 'note');

            const current = readEditableReminder(content, line);
            const next = applyReminderFieldChanges({
                current,
                changes,
                today: todayDateString(REMINDERS_TIME_ZONE),
            });
            const fieldsError = findReminderFieldsError(next);

            if (fieldsError !== null) {
                throw invalidArguments(fieldsError);
            }

            const nextOccurrence = createNextReminderOccurrenceOnCompletion(current, next);
            const updatedReminder = replaceLine(content, line, [serializeReminder(next)]);

            if (nextOccurrence === null) {
                return updatedReminder;
            }

            const inserted = insertLines(updatedReminder, {
                afterLine: getReminderEndLine(content, line),
                blankLinesBefore: 0,
                blankLinesAfter: 0,
                lines: [serializeReminder(nextOccurrence)],
            });

            nextOccurrenceLine = inserted.firstInsertedLine;

            return inserted.content;
        },
        execution,
    });
    const diff = await createFileDiffAsync(path, original, updated, execution);

    const hash = hashContent(updated);

    return {
        path,
        hash,
        changed: updated !== original,
        reminder: readWrittenReminder(path, hash, updated, line),
        nextOccurrence: nextOccurrenceLine === null ? null : readWrittenReminder(path, hash, updated, nextOccurrenceLine),
        ...diff,
    };
}

export type RemindersUpdateCommandResult = Awaited<ReturnType<typeof remindersUpdateCommand>>;
