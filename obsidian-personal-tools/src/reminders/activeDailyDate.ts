import { isActiveDailyDate } from 'senaev-utils/src/obsidianReminders/dailyReminderList';
import { formatDailyNoteBasename } from '../dailyNote/dailyNotePath';

/**
 * Whether the daily note for `noteDate` is active: only today's and future notes are. Today's date
 * is read on every call, so the answer stays correct across midnight.
 */
export const isActiveDailyDateFromToday = (noteDate: string): boolean =>
	isActiveDailyDate({
		noteDate,
		today: formatDailyNoteBasename(new Date()),
	});
