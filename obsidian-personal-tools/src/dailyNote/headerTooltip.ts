/** The reasons why a day is not finished, from what its note has in the metadata cache. */
export function undoneReasons(uncheckedCount: number, unmarkedCheckLabels: readonly string[]): string[] {
	const reasons: string[] = [];

	if (uncheckedCount > 0) {
		reasons.push(uncheckedCount === 1 ? '1 unchecked reminder' : `${uncheckedCount} unchecked reminders`);
	}

	if (unmarkedCheckLabels.length > 0) {
		reasons.push(`not marked: ${unmarkedCheckLabels.join(', ')}`);
	}

	return reasons;
}

/** The reason that the body of the note mentions "sex". */
export const SEX_MENTION_REASON = 'mentions "sex"';

/** The hover text of an arrow: the day it opens, then why that day is not finished, if it is not. */
export function headerTooltip(day: string, reasons: readonly string[]): string {
	return reasons.length === 0 ? day : `${day}: ${reasons.join('; ')}`;
}
