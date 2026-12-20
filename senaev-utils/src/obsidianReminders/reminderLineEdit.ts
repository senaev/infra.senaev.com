import { invalidArguments } from '../commands/CommandError';
import type { DateString } from '../types/Time/DateString/DateString';

import {
    findReminderFieldsError, getReminderLineFormat, parseReminderLine, serializeReminder, type ReminderFields, type ReminderLineFormat,
} from './reminderLine';
import { applyReminderChanges, getNextReminderOccurrence } from './reminderStatusChange';

// The create-or-edit window of the Obsidian plugin: it reads the line under the cursor and writes
// it back with the fields the window changes, in the order the Tasks plugin writes them.

const LIST_ITEM_PREFIX = /^[\s>]*(?:[-*+]|\d+[.)]) +/u;

const EMPTY_REMINDER: ReminderFields = {
    status: 'open',
    description: '',
    source: null,
    priority: 'normal',
    date: null,
    closedDate: null,
    recurrence: null,
};

export type ReminderLineForEdit = ReminderLineFormat & {
    current: ReminderFields;
    /** The line is not a reminder yet: its text becomes the description of a new one. */
    isNew: boolean;
};

/** Reads `line` for the edit window, or returns why it cannot be edited there. */
export function readReminderLineForEdit(line: string): ReminderLineForEdit | { error: string } {
    const parsed = parseReminderLine(line);
    const format = getReminderLineFormat(line);

    if (parsed === null || format === null) {
        const indentation = line.slice(0, line.length - line.trimStart().length);
        const listPrefix = LIST_ITEM_PREFIX.exec(line)?.[0];

        return {
            prefix: listPrefix ?? `${indentation}- `,
            current: {
                ...EMPTY_REMINDER,
                description: line.slice(listPrefix?.length ?? 0).trim(),
            },
            blockLink: '',
            isNew: true,
        };
    }

    if (!parsed.ok) {
        return { error: `The reminder cannot be read: ${parsed.error}` };
    }

    return {
        ...format,
        current: parsed.reminder,
        isNew: false,
    };
}

/**
 * The lines that replace the edited line: the reminder with `changes`, and the next occurrence when
 * the change completes a recurring reminder. Throws a `CommandError` when the fields are invalid.
 */
export function writeEditedReminder({
    edit, changes, today,
}: { edit: ReminderLineForEdit; changes: Partial<ReminderFields>; today: DateString }): string[] {
    const next = applyReminderChanges({
        current: edit.current,
        changes,
        today,
    });
    const fieldsError = findReminderFieldsError(next);

    if (fieldsError !== null) {
        throw invalidArguments(fieldsError);
    }

    const line = serializeReminder(next, edit);
    const nextOccurrence = getNextReminderOccurrence(edit.current, next);

    if (nextOccurrence === null) {
        return [line];
    }

    const nextLine = serializeReminder(nextOccurrence, {
        prefix: edit.prefix,
        blockLink: '',
    });

    return [
        line,
        nextLine,
    ];
}
