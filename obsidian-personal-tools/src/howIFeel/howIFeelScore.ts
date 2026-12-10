import { DIARY_RECORD_MARKER } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';

/** The daily note property that keeps the score of the day. */
export const HOW_I_FEEL_PROPERTY = 'how-i-feel';

/** The vault note that describes the scale. The selector links to it. */
export const HOW_I_FEEL_NOTE = '🩺 How I feel';

export const HOW_I_FEEL_SCORES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

/** The score stored in the property, or `undefined` when it is missing or not a whole number from 0 to 10. */
export function parseHowIFeelScore(value: unknown): number | undefined {
	const score = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;

	return typeof score === 'number' && Number.isInteger(score) && score >= 0 && score <= 10 ? score : undefined;
}

/**
 * The index of the line that the selector goes under: the `---` line that separates the diary from the
 * evening reminders, or the diary marker itself when there is no such line. `undefined` without a marker.
 */
export function findHowIFeelLine(lines: readonly string[]): number | undefined {
	const marker = lines.findIndex((line) => line.trim() === DIARY_RECORD_MARKER);

	if (marker === -1) {
		return undefined;
	}

	for (let index = marker + 1; index < lines.length; index++) {
		const line = lines[index]?.trim();

		if (line === '---') {
			return index;
		}

		if (line !== '') {
			return marker;
		}
	}

	return marker;
}
