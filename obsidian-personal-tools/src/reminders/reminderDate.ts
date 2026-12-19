import { parseDate } from 'chrono-node';
import { DATE_STRING, isDateString, type DateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import { formatDailyNoteBasename } from '../dailyNote/dailyNotePath';

/**
 * The day that `text` names, in words ("next week", "15th of December", "next year") or as
 * `YYYY-MM-DD`, counted from `today`. A day without a year is the next one, as in the Tasks
 * plugin, which reads dates with the same library. `null` when the text names no day.
 */
export function parseReminderDate(text: string, today: Date): DateString | null {
	if (DATE_STRING.test(text)) return isDateString(text) ? text : null;

	const date = parseDate(text, today, { forwardDate: true });
	const day = date === null ? null : formatDailyNoteBasename(date);

	return isDateString(day) ? day : null;
}
