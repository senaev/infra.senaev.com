import { parseDate } from 'chrono-node';
import { DATE_STRING, isDateString, type DateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import { formatDailyNoteBasename } from '../dailyNote/dailyNotePath';

export function parseArbitraryDueDate(text: string, today: Date): DateString | null {
	if (DATE_STRING.test(text)) {
		return isDateString(text) ? text : null;
	}

	const date = parseDate(text, today, { forwardDate: true });
	if (date === null) {
		return null;
	}

	const day = formatDailyNoteBasename(date);
	return isDateString(day) ? day : null;
}
