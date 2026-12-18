/** The reasons why a day is not finished, from what its note has in the metadata cache. */
export function getUndoneReasons(uncheckedCount: number, unmarkedCheckLabels: readonly string[]): string[] {
	const reasons: string[] = [];

	if (uncheckedCount > 0) {
		reasons.push(uncheckedCount === 1 ? '1 unchecked reminder' : `${uncheckedCount} unchecked reminders`);
	}

	if (unmarkedCheckLabels.length > 0) {
		reasons.push(`not marked: ${unmarkedCheckLabels.join(', ')}`);
	}

	return reasons;
}

/** The reason that the body of the note has undesired words, e.g. `mentions "sex"`. */
export function getUndesiredWordsReason(words: readonly string[]): string {
	return `mentions ${words.map((word) => `"${word}"`).join(', ')}`;
}

/** The hover text of an arrow: the day it opens, then why that day is not finished, if it is not. */
export function getHeaderTooltip(day: string, reasons: readonly string[]): string {
	return reasons.length === 0 ? day : `${day}: ${reasons.join('; ')}`;
}
