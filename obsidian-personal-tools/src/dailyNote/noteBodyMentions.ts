/** The word "sex" in the body of a note; the frontmatter is not looked at. */
export function hasSexMention(content: string): boolean {
	const body = content.replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/u, '');
	return /\bsex\b/iu.test(body);
}
