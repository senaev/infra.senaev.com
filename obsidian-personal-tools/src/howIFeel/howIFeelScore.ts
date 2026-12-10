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

/** The YAML between the opening and closing `---` lines of `text`, or `undefined` without frontmatter. */
export function extractFrontmatterYaml(text: string): string | undefined {
	const lines = text.split('\n');

	if (lines[0]?.trimEnd() !== '---') {
		return undefined;
	}

	const end = lines.findIndex((line, index) => index > 0 && line.trimEnd() === '---');

	return end === -1 ? undefined : lines.slice(1, end).join('\n');
}
