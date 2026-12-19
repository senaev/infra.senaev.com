import { isActiveDailyDate } from 'senaev-utils/src/obsidianReminders/dailyReminderList';
import { formatDailyNoteBasename } from '../dailyNote/dailyNotePath';
import type { DateString } from 'senaev-utils/src/types/Time/DateString/DateString';

/** A predicate telling whether the daily note for `noteDate` is the active one. */
export type IsActiveDailyDate = (noteDate: DateString) => boolean;

/**
 * Only today's and future notes are active. Today's date is read on every call,
 * so the answer stays correct across midnight.
 */
export const isActiveDailyDateFromToday: IsActiveDailyDate = (noteDate) =>
	isActiveDailyDate({
		noteDate,
		today: formatDailyNoteBasename(new Date()),
	});
