import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { MAX_EDITABLE_TEXT_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';
import { isString } from 'senaev-utils/src/utils/String/isString';
import {
    isMap, isScalar, isSeq, parseDocument,
} from 'yaml';

import { logger } from '../logger';
import { createOrReplaceFile } from '../vault-store/createOrReplaceFile';
import type { VaultFileManager } from '../vault-store/VaultFileManager';

import { parseTelegramPostLink } from './parseTelegramPostLink';
import { TRACKING_KEY } from './readNoteTracking';

/**
 * Finds the first entry with `link` under the tracking key, and returns where it is in the note, with its quotes.
 * The YAML parser finds it, so it is the same entry that `readNoteTracking` has read. `null` when there is none.
 *
 * If the same channel is listed twice, each published post replaces one entry, and the next run fills in the other.
 */
export function findTrackingLink(text: string, link: string): { start: number; end: number } | null {
    const yamlStart = text.indexOf('\n') + 1;
    const yamlEnd = text.indexOf('\n---', yamlStart - 1);

    if (!text.startsWith('---') || yamlEnd === -1) {
        return null;
    }

    // With the last line break, so Windows line endings are complete.
    const yaml = text.slice(yamlStart, yamlEnd + 1);
    const { contents } = parseDocument(yaml, { uniqueKeys: false });

    if (!isMap(contents)) {
        return null;
    }

    // The last one of repeated keys, as the value that is read.
    const value = contents.items.findLast(({ key }) => isScalar(key) && key.value === TRACKING_KEY)?.value;
    const entries = isSeq(value) ? value.items : [value];
    const entry = entries.find((item) => isScalar(item) && isString(item.value) && item.value.trim() === link);

    if (!entry?.range) {
        return null;
    }

    const [
        start,
        end,
    ] = entry.range;
    // The range of a block scalar (`>-`) includes its last line break, which must stay in the note.
    const source = yaml.slice(start, end).trimEnd();

    return {
        start: yamlStart + start,
        end: yamlStart + start + source.length,
    };
}

/**
 * Swaps one `telegram-post-clone` entry from a channel-only link to the full link of the
 * post we just published, leaving every other entry and the rest of the note untouched.
 *
 * This is the only place where the Telegram sync writes to a note the user authored, so it is
 * deliberately narrow: the file is re-read immediately beforehand, exactly one item is
 * rewritten, and the vault store refuses the write when the note changed meanwhile.
 *
 * Throws rather than writing anything it can't justify — the caller relies on that to avoid
 * ever publishing a second post for the same entry.
 */
export async function replaceTrackingLinkInFrontmatter({
    files, relativePath, originalLink, postLink,
}: {
    files: Pick<VaultFileManager, 'readText' | 'write'>;
    relativePath: string;
    originalLink: string;
    postLink: string;
}): Promise<void> {
    // Checked before touching the file: writing an unusable value would make the note look
    // untracked, and the next edit would publish yet another post.
    if (parseTelegramPostLink(postLink)?.kind !== 'post') {
        throw new Error(`Refusing to write an unusable ${TRACKING_KEY} link: ${postLink}`);
    }

    const execution = createCommandExecution();
    const existingText = await files.readText({
        path: relativePath,
        maxBytes: MAX_EDITABLE_TEXT_FILE_BYTES,
        execution,
    });
    const place = findTrackingLink(existingText, originalLink);

    if (place === null) {
        throw new Error(`Note "${relativePath}" no longer lists ${originalLink} under ${TRACKING_KEY}`);
    }

    const write = createOrReplaceFile({
        path: relativePath,
        existingText,
        newText: `${existingText.slice(0, place.start)}${postLink}${existingText.slice(place.end)}`,
    });

    await files.write({
        writes: [write],
        execution,
    });

    logger.info({
        relativePath,
        originalLink,
        postLink,
    }, '✍️ Wrote post link back to note');
}
