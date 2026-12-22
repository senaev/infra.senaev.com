import {
	findReminderFieldsError,
	serializeReminder,
	type ReminderFields,
	type ReminderLineStatusUpdate,
} from 'senaev-utils/src/obsidianReminders/reminderLine';
import { applyReminderFieldChanges, createNextReminderOccurrenceOnCompletion } from 'senaev-utils/src/obsidianReminders/reminderStatusChange';
import { formatDailyNoteBasename } from '../dailyNote/dailyNotePath';

/** The changes that the edit window can make. */
export type ReminderEditChanges = Pick<ReminderFields, 'status' | 'description' | 'priority' | 'dueDate' | 'recurrence'>;

/** Throws with a message for the user when the changed reminder is not valid. */
export function getReminderEditUpdate(current: ReminderFields, changes: ReminderEditChanges): ReminderLineStatusUpdate {
	const next = applyReminderFieldChanges({ current, changes, today: formatDailyNoteBasename(new Date()) });
	const error = findReminderFieldsError(next);
	if (error !== null) {
		throw new Error(error);
	}

	const nextOccurrence = createNextReminderOccurrenceOnCompletion(current, next);
	return {
		ok: true,
		line: serializeReminder(next),
		nextOccurrence: nextOccurrence === null ? null : serializeReminder(nextOccurrence),
	};
}
