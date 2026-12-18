import { stripFrontmatter } from 'senaev-utils/src/obsidianNotes/stripFrontmatter';

/**
 * Words that mark a day as not finished when its daily note has one of them in the body. Each item is
 * one word, in lower case; it matches the whole word in any case: `sex` matches `Sex`, not `Essex`.
 */
export const UNDESIRED_WORDS: readonly string[] = ['sex'];

/** A run of letters and digits, in any script. */
const WORD_PATTERN = /[\p{L}\p{N}]+/gu;

/**
 * The items of `undesiredWords` that the body of a note has, in the order of the list. The frontmatter
 * is not looked at.
 */
export function findUndesiredWords(content: string, undesiredWords: readonly string[] = UNDESIRED_WORDS): string[] {
	// `stripFrontmatter` reads `\n` fences only.
	const { body } = stripFrontmatter(content.replaceAll('\r\n', '\n'));
	const words = new Set(body.toLowerCase().match(WORD_PATTERN));

	return undesiredWords.filter((word) => words.has(word));
}
