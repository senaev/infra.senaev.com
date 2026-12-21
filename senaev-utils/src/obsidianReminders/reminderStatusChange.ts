import { invalidArguments } from '../commands/CommandError';
import type { DateString } from '../types/Time/DateString/DateString';

import type { ReminderFields } from './reminderLine';
import { getNextRecurrenceDueDate } from './reminderRecurrence';

/** Closed reminders have a closed date. Reopening clears it. */
export function applyReminderFieldChanges({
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

/** Completing a recurring reminder creates a new open occurrence. */
export function createNextReminderOccurrenceOnCompletion(current: ReminderFields, next: ReminderFields): ReminderFields | null {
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
