import { isObject, isObjectOrArray } from 'senaev-utils/src/types/Object/Object';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import {
    Document, isMap, isScalar, type Pair, parseDocument,
} from 'yaml';
import { CommandError } from 'senaev-utils/src/commands/CommandError';
import { stripFrontmatter } from 'senaev-utils/src/obsidianNotes/stripFrontmatter';
import { isString } from 'senaev-utils/src/utils/String/isString';
import { getObjectKeys } from 'senaev-utils/src/utils/Object/getObjectKeys/getObjectKeys';
import { getObjectEntries } from 'senaev-utils/src/utils/Object/getObjectEntries/getObjectEntries';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';

import { parseNoteFrontmatter } from '../../markdown/parseNoteFrontmatter';

export type NoteParts = {
    frontmatter: JsonObject | null;
    /** Set when the frontmatter is not valid YAML, together with the raw block. */
    frontmatterError?: string;
    frontmatterRaw?: string;
    body: string;
};

export function splitNote(content: string): NoteParts {
    const { frontmatter: raw, body } = stripFrontmatter(content);

    if (raw === '') {
        return {
            frontmatter: null,
            body,
        };
    }

    try {
        return {
            frontmatter: parseNoteFrontmatter(content),
            body,
        };
    } catch (error) {
        return {
            frontmatter: null,
            frontmatterError: stringifyUnknownError(error),
            frontmatterRaw: raw,
            body,
        };
    }
}

/** The texts of a property that is a list or a single text. */
export function readTextList(frontmatter: Readonly<JsonObject>, key: string): string[] {
    const value = frontmatter[key];
    const list = Array.isArray(value) ? value : [value];

    return list
        .filter(isString)
        .map((text) => text.trim())
        .filter((text) => text !== '');
}

/** Obsidian accepts `aliases` as a list or a single string. */
export function readAliases(frontmatter: Readonly<JsonObject>): string[] {
    return readTextList(frontmatter, 'aliases');
}

/**
 * `yaml` attaches a comment line to the key below it, so a plain delete would remove a
 * comment that belongs to the note, not to the property. It moves to the next key instead,
 * or to the end of the block when the deleted key was the last one.
 */
function deleteKeepingComments(document: Document, key: string): void {
    const map = document.contents;

    if (!isMap(map)) {
        document.delete(key);

        return;
    }

    const deleted = map.items.find((pair) => isScalar(pair.key) && pair.key.value === key);

    if (deleted !== undefined) {
        deletePairKeepingComments(document, deleted);
    }
}

/** Deletes `deleted` from the properties of `document` the same way as `deleteKeepingComments`. */
function deletePairKeepingComments(document: Document, deleted: Pair): void {
    const map = document.contents;
    const index = isMap(map) ? map.items.indexOf(deleted) : -1;

    if (!isMap(map) || index === -1) {
        return;
    }

    map.items.splice(index, 1);

    const comment = isScalar(deleted.key) ? deleted.key.commentBefore : null;

    if (comment === null || comment === undefined || comment === '') {
        return;
    }

    const next = map.items[index];

    if (next !== undefined && isScalar(next.key)) {
        next.key.commentBefore = next.key.commentBefore ? `${comment}\n${next.key.commentBefore}` : comment;
    } else {
        document.comment = document.comment ? `${document.comment}\n${comment}` : comment;
    }
}

/** YAML that Obsidian writes can repeat a key. */
function countKey(document: Document, key: string): number {
    const map = document.contents;

    if (isMap(map)) {
        return map.items.filter((pair) => isScalar(pair.key) && pair.key.value === key).length;
    }

    return 0;
}

function readEditableFrontmatter(content: string): { document: Document; body: string } {
    const { frontmatter: raw, body } = stripFrontmatter(content);
    // stripFrontmatter returns the content unchanged when it finds no block.
    const hasBlock = body !== content;

    if (!hasBlock && content.startsWith('---')) {
        throw new CommandError(
            'conflict',
            'The note starts with "---" but has no frontmatter block that can be edited safely (unterminated block or Windows line endings)'
        );
    }

    const document = parseDocument(raw, { uniqueKeys: false });

    if (document.errors.length > 0) {
        throw new CommandError('conflict', `The frontmatter is not valid YAML: ${document.errors[0]?.message ?? ''}`);
    }

    // Empty contents are fine: `set` creates the map on first use.
    const existing: unknown = document.toJS();

    if (existing !== null && !isObject(existing)) {
        throw new CommandError('conflict', 'The frontmatter is not a set of properties');
    }

    return {
        document,
        body,
    };
}

/** `null` deletes a property; comments, key order and formatting of the others stay. */
export function setFrontmatterProperties(content: string, properties: JsonObject): string {
    const { document, body } = readEditableFrontmatter(content);

    for (const [
        key,
        value,
    ] of getObjectEntries(properties)) {
        if (value === null) {
            deleteKeepingComments(document, key);
        } else {
            document.set(key, value);
        }
    }

    const updated: unknown = document.toJS();
    const hasComments = Boolean(document.comment) || Boolean(document.commentBefore);
    const isEmpty = (!isObjectOrArray(updated) || getObjectKeys(updated).length === 0) && !hasComments;

    if (isEmpty) {
        return body;
    }

    return `---\n${document.toString()}---\n${body}`;
}

/** Like `setFrontmatterProperties`, but `null` leaves the property empty (`key:`), as Obsidian does. */
export function setFrontmatterValues(content: string, values: JsonObject): string {
    const { document, body } = readEditableFrontmatter(content);

    for (const [
        key,
        value,
    ] of getObjectEntries(values)) {
        // A repeated key reads as its last occurrence, but `set` changes the first: drop the earlier ones.
        while (countKey(document, key) > 1) {
            deleteKeepingComments(document, key);
        }

        document.set(key, value);
    }

    // `nullStr` applies only to the values written here: a null already written as `null` or `~` keeps its text.
    return `---\n${document.toString({ nullStr: '' })}---\n${body}`;
}

export function formatFrontmatterBlock(properties: JsonObject): string {
    return `---\n${new Document(properties).toString()}---\n`;
}
