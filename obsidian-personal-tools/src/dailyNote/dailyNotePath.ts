import type { TFile } from 'obsidian';
import { DAILY_NOTE_FOLDER } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import { DATE_STRING } from 'senaev-utils/src/types/Time/DateString/DateString';

/** Vault-root folder that periodic daily notes live in; shared with obsidian-sync. */
export { DAILY_NOTE_FOLDER };

/** Whether `value` is a bare `YYYY-MM-DD` daily note date, e.g. `2026-08-01`. */
export function isDailyNoteDateString(value: string): boolean {
	return DATE_STRING.test(value);
}

/** Formats `date` as `YYYY-MM-DD`, using local (not UTC) date parts. */
export function formatDailyNoteBasename(date: Date): string {
	const year = date.getFullYear();
	const month = String(date.getMonth() + 1).padStart(2, '0');
	const day = String(date.getDate()).padStart(2, '0');
	return `${year}-${month}-${day}`;
}

/** Returns the vault path of the daily note for `date`, e.g. `periodic/day/2026-08-01.md`. */
export function getDailyNotePath(date: Date): string {
	return `${DAILY_NOTE_FOLDER}${formatDailyNoteBasename(date)}.md`;
}

/**
 * Returns the calendar date represented by `file`, or `null` if `file` is
 * not a periodic daily note (i.e. it doesn't live in `periodic/day/` or its
 * name isn't a `YYYY-MM-DD` date).
 */
export function getDailyNoteDate(file: TFile | null): Date | null {
	if (!file) {
		return null;
	}

	if (!file.path.startsWith(DAILY_NOTE_FOLDER)) {
		return null;
	}

	const match = DATE_STRING.exec(file.basename);
	if (!match) {
		return null;
	}

	const [, year, month, day] = match;
	const date = new Date(Number(year), Number(month) - 1, Number(day));

	// Avoid the date shifting to the previous/next day due to DST edge cases.
	date.setHours(12, 0, 0, 0);

	return date;
}
