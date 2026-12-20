import { invalidArguments } from '../commands/CommandError';
import type { DateString } from '../types/Time/DateString/DateString';
import { getObjectValues } from '../utils/Object/getObjectValues';

import {
    CLOSED_EMOJI,
    DUE_DATE_EMOJI,
    STATUS_SYMBOL,
    parseReminderLine,
    reminderDateFieldPattern,
    splitReminderLine,
    type ReminderFields,
    type ReminderStatus,
} from './reminderLine';
import { getNextRecurrenceDueDate } from './reminderRecurrence';

// How a reminder is closed and reopened, shared by the Obsidian plugin and the Obsidian MCP tools:
// a closed reminder has the day it was closed on (✅ done, ❌ cancelled), an open one has none,
// and completing a recurring reminder adds its next occurrence on the line below.

/** The new fields: a closed reminder always has a closed date, an open reminder never has one. */
export function applyReminderChanges({
    current, changes, today,
}: { current: ReminderFields; changes: Partial<ReminderFields>; today: DateString }): ReminderFields {
    const next = {
        ...current,
        ...changes,
    };

    if (next.status === 'open') {
        if (changes.closedDate !== undefined && changes.closedDate !== null) {
            throw invalidArguments('"closedDate" can be set only for a done or cancelled reminder');
        }

        return {
            ...next,
            closedDate: null,
        };
    }

    const isNewlyClosed = current.status !== next.status && changes.closedDate === undefined;

    return {
        ...next,
        closedDate: isNewlyClosed || next.closedDate === null ? today : next.closedDate,
    };
}

/** The open reminder that follows a recurring reminder completed by the change from `current` to `next`. */
export function getNextReminderOccurrence(current: ReminderFields, next: ReminderFields): ReminderFields | null {
    if (current.status === 'done' || next.status !== 'done' || next.recurrence === null) {
        return null;
    }

    if (next.dueDate === null || next.closedDate === null) {
        throw invalidArguments('A recurring reminder needs a due date to be completed');
    }

    return {
        ...next,
        blockId: null,
        status: 'open',
        closedDate: null,
        dueDate: getNextRecurrenceDueDate({
            recurrence: next.recurrence,
            date: next.dueDate,
            completedOn: next.closedDate,
        }),
    };
}

const CLOSED_DATE_MARKERS = getObjectValues(CLOSED_EMOJI);

const CLOSED_DATE_FIELDS = new RegExp(` *${reminderDateFieldPattern(CLOSED_DATE_MARKERS)}`, 'gu');

const DATE_FIELD = new RegExp(reminderDateFieldPattern([DUE_DATE_EMOJI]), 'u');

/**
 * Sets the status of any reminder line, changing only its checkbox and its ✅/❌ date, so that
 * nothing else the line has is lost. Returns the lines that replace it: the line, and the next
 * occurrence when a recurring reminder with a date is completed. `null` when the line is not a
 * reminder that can be read.
 */
export function changeReminderLineStatus({
    line, status, today,
}: { line: string; status: ReminderStatus; today: DateString }): string[] | null {
    const parsed = parseReminderLine(line);
    const parts = splitReminderLine(line);

    if (parsed === null || !parsed.ok || parts === null) {
        return null;
    }

    const current = parsed.reminder;

    if (current.status === status) {
        return [line];
    }

    const fields = parts.fields.replace(CLOSED_DATE_FIELDS, '');
    const closedField = status === 'open' ? '' : ` ${CLOSED_EMOJI[status]} ${today}`;
    const changed = `${parts.beforeStatus}${STATUS_SYMBOL[status]}${parts.afterStatus}${fields}${closedField}${parts.blockLink}`;
    const { recurrence, dueDate } = current;

    if (status !== 'done' || recurrence === null || dueDate === null) {
        return [changed];
    }

    const nextDate = getNextRecurrenceDueDate({
        recurrence,
        date: dueDate,
        completedOn: today,
    });
    // The next occurrence is a new reminder, so it does not take the block link of this one.
    const nextFields = fields.replace(DATE_FIELD, (_match, prefix: string) => `${prefix}${nextDate}`);

    return [
        changed,
        `${parts.beforeStatus}${STATUS_SYMBOL.open}${parts.afterStatus}${nextFields}`,
    ];
}
