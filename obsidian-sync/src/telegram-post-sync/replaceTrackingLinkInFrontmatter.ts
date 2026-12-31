import { logger } from '../logger';
import type { VaultFileManager } from '../vault-store/VaultFileManager';

import { parseTelegramPostLink } from './parseTelegramPostLink';
import { TRACKING_KEY } from './readNoteTracking';
import { unquoteFrontmatterItem } from './unquoteFrontmatterItem';
import { updateNoteFrontmatter } from './updateNoteFrontmatter';

/**
 * Swaps one `telegram-post-clone` entry from a channel-only link to the full link of the
 * post we just published, leaving every other entry and the rest of the note untouched.
 *
 * This is the only place obsidian-sync writes to a note the user authored, so it is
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

    await updateNoteFrontmatter({
        files,
        relativePath,
        rewrite: ({ lines, closingIndex }) => {
            // Matching includes the colon, so this cannot latch onto a longer key the tracking key
            // happens to be a prefix of.
            const keyIndex = lines.findIndex((line, index) =>
                index > 0 && index < closingIndex && line.trim().startsWith(`${TRACKING_KEY}:`));
            const keyLine = keyIndex === -1 ? undefined : lines[keyIndex];

            if (keyLine === undefined) {
                throw new Error(`Note "${relativePath}" no longer has a ${TRACKING_KEY} key`);
            }

            const replacedLines = replaceItem({
                lines,
                keyIndex,
                keyLine,
                closingIndex,
                originalLink,
                postLink,
            });

            if (replacedLines === null) {
                throw new Error(`Note "${relativePath}" no longer lists ${originalLink} under ${TRACKING_KEY}`);
            }

            return replacedLines;
        },
    });

    logger.info({
        relativePath,
        originalLink,
        postLink,
    }, '✍️ Wrote post link back to note');
}

type ReplaceInput = {
    lines: string[];
    keyIndex: number;
    keyLine: string;
    closingIndex: number;
    originalLink: string;
    postLink: string;
};

/**
 * Rewrites the first item matching `originalLink`, in whichever of the three YAML shapes the
 * key uses. Returns null when no item matches, which the caller treats as an error.
 *
 * Only the first match is replaced: if the same channel is listed twice, each published post
 * consumes one entry, and the next run fills in the other.
 */
function replaceItem({
    lines,
    keyIndex,
    keyLine,
    closingIndex,
    originalLink,
    postLink,
}: ReplaceInput): string[] | null {
    const updated = [...lines];
    const indent = keyLine.slice(0, keyLine.length - keyLine.trimStart().length);
    const inlineValue = keyLine.trim().slice(TRACKING_KEY.length + 1).trim();

    // telegram-post-clone: [link, link]
    if (inlineValue.startsWith('[')) {
        const items = inlineValue.replace(/^\[|\]$/g, '').split(',');
        const itemIndex = items.findIndex((item) => unquoteFrontmatterItem(item) === originalLink);

        if (itemIndex === -1) {
            return null;
        }

        items[itemIndex] = postLink;
        updated[keyIndex] = `${indent}${TRACKING_KEY}: [${items.map((item) => item.trim()).join(', ')}]`;

        return updated;
    }

    // telegram-post-clone: link
    if (inlineValue !== '') {
        if (unquoteFrontmatterItem(inlineValue) !== originalLink) {
            return null;
        }

        updated[keyIndex] = `${indent}${TRACKING_KEY}: ${postLink}`;

        return updated;
    }

    // telegram-post-clone:
    //   - link
    //   - link
    for (let index = keyIndex + 1; index < closingIndex; index += 1) {
        const line = updated[index];

        if (line === undefined) {
            break;
        }

        const trimmed = line.trim();

        if (!trimmed.startsWith('- ') && trimmed !== '-') {
            // Any other content ends the block — either the next key or a blank line.
            break;
        }

        const rawItem = trimmed.slice(1);

        if (unquoteFrontmatterItem(rawItem) !== originalLink) {
            continue;
        }

        const itemIndent = line.slice(0, line.length - line.trimStart().length);

        updated[index] = `${itemIndent}- ${postLink}`;

        return updated;
    }

    return null;
}
