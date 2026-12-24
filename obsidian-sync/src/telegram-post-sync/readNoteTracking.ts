import { CommandError } from 'senaev-utils/src/commands/CommandError';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { isCommandErrorWithCode } from 'senaev-utils/src/commands/isCommandErrorWithCode';
import { MAX_EDITABLE_TEXT_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';
import { stripFrontmatter } from 'senaev-utils/src/obsidianNotes/stripFrontmatter';

import { logger } from '../logger';
import type { VaultFileManager } from '../vault-store/VaultFileManager';

import { parseTelegramPostLink } from './parseTelegramPostLink';
import { readFrontmatterList } from './readFrontmatterList';
import type { TrackedNote, TrackedTarget } from './trackedNotes';

/** Frontmatter key that opts a note into being mirrored to one or more Telegram posts. */
export const TRACKING_KEY = 'telegram-post-clone';

export type NoteTracking = {
    tracked: TrackedNote;
    content: string;
};

/**
 * Reads a note and decides whether it is tracked.
 *
 * The key accepts a single link or a list of them, in any of the YAML shapes Obsidian
 * writes. Unusable entries are warned about and skipped rather than failing the whole note,
 * so one typo can't stop the other mirrors from updating.
 *
 * Returns null when the file is gone or is not text, carries no `telegram-post-clone` key, or
 * has no usable link left — all of which mean "not tracked" rather than "error". Fails when the
 * disk does, because then it is not known whether the note is tracked.
 */
export async function readNoteTracking(
    files: Pick<VaultFileManager, 'readText' | 'stat'>,
    relativePath: string
): Promise<NoteTracking | null> {
    const execution = createCommandExecution();
    let content: string;
    let mtimeMs: number;

    try {
        // The time first: if the note changes before it is read, the old time makes the next
        // reconcile read it again. The other way round, that change would be missed.
        const { modifiedAt } = await files.stat({
            path: relativePath,
            execution,
        });

        mtimeMs = modifiedAt.getTime();
        content = await files.readText({
            path: relativePath,
            maxBytes: MAX_EDITABLE_TEXT_FILE_BYTES,
            execution,
        });
    } catch (error) {
        if (isCommandErrorWithCode(error, 'not_found')) {
            return null;
        }

        // Only the store's own errors say something about the note itself, e.g. that it is not text.
        if (error instanceof CommandError) {
            logger.warn({
                err: error,
                relativePath,
            }, '⚠️ Could not read note, so it will not be synced');

            return null;
        }

        throw error;
    }

    const { frontmatter } = stripFrontmatter(content);

    warnAboutRepeatedKey(relativePath, frontmatter);

    const links = readFrontmatterList(frontmatter, TRACKING_KEY);

    if (links.length === 0) {
        return null;
    }

    const targets: TrackedTarget[] = [];

    for (const link of links) {
        const target = parseTelegramPostLink(link);

        if (target === null) {
            logger.warn(
                {
                    relativePath,
                    link,
                },
                `⚠️ Unsupported ${TRACKING_KEY} link — expected https://t.me/c/<channel>[/<message>]`
            );
            continue;
        }

        targets.push({
            link,
            target,
        });
    }

    if (targets.length === 0) {
        logger.warn(
            { relativePath },
            `⚠️ Note has a ${TRACKING_KEY} key but no usable link, so it will not be synced`
        );

        return null;
    }

    return {
        tracked: {
            relativePath,
            targets,
            mtimeMs,
        },
        content,
    };
}

/**
 * YAML keeps only the last of repeated keys, and our reader keeps only the first — either
 * way links go missing silently, which is exactly the failure this warning exists to avoid.
 */
function warnAboutRepeatedKey(relativePath: string, frontmatter: string): void {
    const occurrences = frontmatter
        .split('\n')
        .filter((line) => line.trim().startsWith(`${TRACKING_KEY}:`)).length;

    if (occurrences > 1) {
        logger.warn(
            {
                relativePath,
                occurrences,
            },
            `⚠️ ${TRACKING_KEY} appears more than once — only the first is used, ` + 'list the links under a single key instead'
        );
    }
}
