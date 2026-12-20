import { compareReminders, isReminderInDailyNote } from 'senaev-utils/src/obsidianReminders/dailyReminderList';
import type { DateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import type { IndexedReminder } from './noteReminders';

function sortable({ path, line, reminder }: IndexedReminder) {
	return { priority: reminder.priority, path, line: line + 1 };
}

/**
 * The reminders that the daily note of `noteDate` lists, in their order. The rules are shared with the
 * Obsidian MCP tools (senaev-utils `dailyReminderList.ts`), so both list the same reminders.
 */
export function selectDailyReminders(
	reminders: readonly IndexedReminder[],
	{ noteDate, isActiveNote }: { noteDate: DateString; isActiveNote: boolean },
): IndexedReminder[] {
	return reminders
		.filter(({ path, reminder }) => isReminderInDailyNote({ ...reminder, path }, { noteDate, isActiveNote }))
		.sort((left, right) => compareReminders(sortable(left), sortable(right)));
}
