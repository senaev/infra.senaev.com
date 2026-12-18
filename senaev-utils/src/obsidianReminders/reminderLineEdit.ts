import { invalidArguments } from '../commands/CommandError';
import type { DateString } from '../types/Time/DateString/DateString';

import {
    findReminderFieldsError, parseReminderLine, serializeReminder, splitReminderLine, type ReminderFields,
} from './reminderLine';
import { applyReminderChanges, getNextReminderOccurrence } from './reminderStatusChange';

// The create-or-edit window of the Obsidian plugin: it reads the line under the cursor and writes
// it back with the fields the window changes, in the order the Tasks plugin writes them.

/** Fields of the Tasks format that the model does not keep; a line with one cannot be rewritten. */
const UNSUPPORTED_FIELD_EMOJI = [
    '🛫',
    '⏳',
    '⌛',
    '➕',
    '🏁',
    '⛔',
    '🆔',
] as const;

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

export type ReminderLineForEdit = {
    /** Indentation and list marker, kept when the line is written. */
    prefix: string;
    current: ReminderFields;
    /** ` ^block-id` or empty, kept at the end of the line. */
    blockLink: string;
    /** The line is not a reminder yet: its text becomes the description of a new one. */
    isNew: boolean;
};

/** Reads `line` for the edit window, or returns why it cannot be edited there. */
export function readReminderLineForEdit(line: string): ReminderLineForEdit | { error: string } {
    const parsed = parseReminderLine(line);
    const parts = splitReminderLine(line);

    if (parsed === null || parts === null) {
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

    const unsupported = UNSUPPORTED_FIELD_EMOJI.filter((emoji) => parts.fields.includes(emoji));

    if (unsupported.length > 0) {
        return { error: `The reminder has fields that the edit window would drop: ${unsupported.join(' ')}` };
    }

    return {
        prefix: parts.beforeStatus.slice(0, -1),
        current: parsed.reminder,
        blockLink: parts.blockLink,
        isNew: false,
    };
}

function writeLine({
    prefix, reminder, blockLink,
}: { prefix: string; reminder: ReminderFields; blockLink: string }): string {
    // `serializeReminder` starts the line with `- `.
    return `${prefix}${serializeReminder(reminder).slice(2)}${blockLink}`;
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

    const nextOccurrence = getNextReminderOccurrence(edit.current, next);

    return [
        writeLine({
            prefix: edit.prefix,
            reminder: next,
            blockLink: edit.blockLink,
        }),
        ...nextOccurrence === null
            ? []
            : [
                writeLine({
                    prefix: edit.prefix,
                    reminder: nextOccurrence,
                    blockLink: '',
                }),
            ],
    ];
}
