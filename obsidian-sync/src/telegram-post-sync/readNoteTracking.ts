import { CommandError } from 'senaev-utils/src/commands/CommandError';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { isCommandErrorWithCode } from 'senaev-utils/src/commands/isCommandErrorWithCode';
import { MAX_EDITABLE_TEXT_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';

import { logger } from '../logger';
import type { VaultFileManager } from '../vault-store/VaultFileManager';
import { readAliases, readTextList } from '../vault-tools/markdown/frontmatter';

import { parseTelegramPostLink } from './parseTelegramPostLink';
import type { TrackedNote, TrackedTarget } from './trackedNotes';

/** Frontmatter key that opts a note into being mirrored to one or more Telegram posts. */
export const TRACKING_KEY = 'telegram-post-clone';

export type NoteTracking = {
    tracked: TrackedNote;
    aliases: string[];
    content: string;
};

type TrackingFiles = Pick<VaultFileManager, 'readFrontmatter' | 'readText' | 'stat'>;

type TrackedNoteParts = {
    links: string[];
    aliases: string[];
    content: string;
    mtimeMs: number;
};

/** `null` when the note has no links. The text is read only for a note with links. */
async function readTrackedNoteParts(files: TrackingFiles, relativePath: string): Promise<TrackedNoteParts | null> {
    const target = {
        path: relativePath,
        execution: createCommandExecution(),
    };
    // The time first: if the note changes before it is read, the old time makes the next
    // reconcile read it again. The other way round, that change would be missed.
    const { modifiedAt } = await files.stat(target);
    const frontmatter = await files.readFrontmatter(target) ?? {};
    const links = readTextList(frontmatter, TRACKING_KEY);

    if (links.length === 0) {
        return null;
    }

    return {
        links,
        aliases: readAliases(frontmatter),
        content: await files.readText({
            ...target,
            maxBytes: MAX_EDITABLE_TEXT_FILE_BYTES,
        }),
        mtimeMs: modifiedAt.getTime(),
    };
}

/**
 * Reads a note and decides whether it is tracked.
 *
 * The key accepts a single link or a list of them. Unusable entries are warned about and skipped
 * rather than failing the whole note, so one typo can't stop the other mirrors from updating.
 *
 * Returns null when the file is gone or is not text, its frontmatter is not valid, it carries no
 * `telegram-post-clone` key, or has no usable link left — all of which mean "not tracked" rather
 * than "error". Fails when the disk does, because then it is not known whether the note is tracked.
 */
export async function readNoteTracking(files: TrackingFiles, relativePath: string): Promise<NoteTracking | null> {
    let parts: TrackedNoteParts | null;

    try {
        parts = await readTrackedNoteParts(files, relativePath);
    } catch (error) {
        if (isCommandErrorWithCode(error, 'not_found')) {
            return null;
        }

        // Only the store's own errors say something about the note itself, e.g. that it is not text.
        if (error instanceof CommandError) {
            // Without the message: the one of the YAML parser quotes the note.
            logger.warn({
                code: error.code,
                relativePath,
            }, '⚠️ Could not read note, so it will not be synced');

            return null;
        }

        throw error;
    }

    if (parts === null) {
        return null;
    }

    const targets: TrackedTarget[] = [];

    for (const link of parts.links) {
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
            mtimeMs: parts.mtimeMs,
        },
        aliases: parts.aliases,
        content: parts.content,
    };
}
