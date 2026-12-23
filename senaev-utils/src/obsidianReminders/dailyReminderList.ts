import { DATE_STRING, type DateString } from '../types/Time/DateString/DateString';

import {
    REMINDER_PRIORITIES, type ReminderFields, type ReminderPriority,
} from './reminderLine';

// The reminder list of a daily note, shared by the senaev-personal-tools Obsidian plugin
// and the obsidian-sync MCP tools, so both show the same reminders in the same order.

/** Root folders whose reminders are never listed. */
export const REMINDER_EXCLUDED_ROOT_FOLDERS = [
    '_templates',
    'plugins/senaev-personal-tools',
] as const;

/** Reminders in dot-folders (`.obsidian`, `.trash`, …) and the excluded root folders are ignored. */
export function isReminderPathExcluded(path: string): boolean {
    return path.split('/').some((part) => part.startsWith('.')) || REMINDER_EXCLUDED_ROOT_FOLDERS.some((folder) => path === folder || path.startsWith(`${folder}/`));
}

const PRIORITIES_LISTED_WITHOUT_DUE_DATE: readonly ReminderPriority[] = [
    'highest',
    'high',
    'medium',
    'normal',
];

/**
 * Whether the daily note for `noteDate` is the "active" one, which lists the open reminders.
 * Past notes are a record of what was closed on the day, so they do not repeat the
 * backlog. Only today and future notes are active, also when today's note does not exist.
 * A note whose name is not a date (the template) is active, so that it shows open reminders
 * instead of looking broken.
 */
export function isActiveDailyDate({ noteDate, today }: { noteDate: string; today: DateString }): boolean {
    if (!DATE_STRING.test(noteDate)) {
        return true;
    }

    return noteDate >= today;
}

export type DailyReminder = {
    path: string;
} & Pick<ReminderFields, 'status' | 'priority' | 'dueDate' | 'closedDate'>;

/**
 * Whether a reminder belongs in the reminder list of the daily note for `noteDate`.
 *
 * A closed reminder is listed on the note of the day it was closed on. An open reminder is
 * listed only on the active note, when its due date is on or before the note's day, or it has
 * no due date and normal or higher priority. It does not matter which note the reminder is in, so
 * reminders written in a daily note are listed too.
 */
export function isReminderInDailyNote(reminder: DailyReminder, { noteDate, isTodayOrLater }: { noteDate: string; isTodayOrLater: boolean }): boolean {
    if (reminder.status !== 'open') {
        return reminder.closedDate === noteDate;
    }

    if (!isTodayOrLater) {
        return false;
    }

    if (reminder.dueDate !== null) {
        return reminder.dueDate <= noteDate;
    }

    return PRIORITIES_LISTED_WITHOUT_DUE_DATE.includes(reminder.priority);
}

export type SortableReminder = {
    priority: ReminderPriority;
    path: string;
    /** Line number in the file. Use the same numbering convention for all items in a sort. */
    line: number;
};

/** Sorts by priority (highest first), then path, then line. */
export function compareReminders(a: SortableReminder, b: SortableReminder): number {
    const byPriority = REMINDER_PRIORITIES.indexOf(a.priority) - REMINDER_PRIORITIES.indexOf(b.priority);
    const byPath = a.path.localeCompare(b.path, undefined, { numeric: true });

    return byPriority || byPath || a.line - b.line;
}
