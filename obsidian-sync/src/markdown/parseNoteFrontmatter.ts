import { stripFrontmatter } from 'senaev-utils/src/obsidianNotes/stripFrontmatter';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';
import { parse } from 'yaml';

/** The frontmatter of a note as an object, or `null` when it has none. Throws for bad YAML. */
export function parseNoteFrontmatter(content: string): JsonObject | null {
    const normalizedContent = content.replaceAll('\r\n', '\n');

    const { frontmatter } = stripFrontmatter(normalizedContent);

    if (frontmatter === '') {
        return null;
    }

    // Obsidian accepts a repeated key, so the parser must not reject the whole note for it.
    const parsed: unknown = parse(frontmatter, { uniqueKeys: false });

    if (isObject(parsed)) {
        return parsed;
    }

    return null;
}
