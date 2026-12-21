import { compareReminders, isReminderInDailyNote } from 'senaev-utils/src/obsidianReminders/dailyReminderList';
import type { DateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import type { IndexedReminder } from './noteReminders';

function sortable({ path, line, reminder }: IndexedReminder) {
	return { path, line: line + 1, priority: reminder.priority };
}

export function selectDailyReminders(reminders: readonly IndexedReminder[], date: {
	noteDate: DateString;
	isActiveNote: boolean;
}): IndexedReminder[] {
	return reminders.filter(({ path, reminder }) => isReminderInDailyNote({ ...reminder, path }, date))
		.sort((left, right) => compareReminders(sortable(left), sortable(right)));
}
