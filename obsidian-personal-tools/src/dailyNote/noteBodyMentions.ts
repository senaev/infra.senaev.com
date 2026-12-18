import { stripFrontmatter } from 'senaev-utils/src/obsidianNotes/stripFrontmatter';

/** The word "sex" in the body of a note; the frontmatter is not looked at. */
export function hasSexMention(content: string): boolean {
	// `stripFrontmatter` reads `\n` fences only.
	const { body } = stripFrontmatter(content.replaceAll('\r\n', '\n'));
	return /\bsex\b/iu.test(body);
}
