import type { Stats } from 'node:fs';
import {
    mkdir, readFile, stat,
} from 'node:fs/promises';
import { dirname } from 'node:path';

import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { withExclusiveFileWrite } from 'senaev-utils/src/files/withExclusiveFileWrite';
import { isNotFoundError } from 'senaev-utils/src/utils/Error/isNotFoundError/isNotFoundError';
import { createFileIfNotExists, replaceFileAtomically } from 'senaev-utils/src/utils/fs/atomicFileWrite/atomicFileWrite';

import { SHORT_LINKS_FILE_PATH } from '../vaultPaths';

import { generateUniqueShortLinkId } from './generateUniqueShortLinkId';
import {
    addShortLink, createShortLinksDatabase, readShortLinks,
} from './shortLinksDatabase';

type ShortLinksCache = {
    mtimeMs: number;
    size: number;
    image: Uint8Array;
    links: Map<string, string>;
};

// In-memory mirror of the database, refreshed only when the file's mtime/size change.
let cache: ShortLinksCache | null = null;
let writeQueue: Promise<unknown> = Promise.resolve();

async function statIfExists(path: string): Promise<Stats | null> {
    try {
        return await stat(path);
    } catch (error) {
        if (isNotFoundError(error)) {
            return null;
        }

        throw error;
    }
}

/** Ensures the cache reflects the file on disk, reloading only if it changed. `null` if there is no file. */
async function ensureCacheFresh(): Promise<ShortLinksCache | null> {
    const fileStat = await statIfExists(SHORT_LINKS_FILE_PATH);

    if (fileStat === null) {
        cache = null;

        return null;
    }

    if (cache && cache.mtimeMs === fileStat.mtimeMs && cache.size === fileStat.size) {
        return cache;
    }

    const image = await readFile(SHORT_LINKS_FILE_PATH);

    cache = {
        mtimeMs: fileStat.mtimeMs,
        size: fileStat.size,
        image,
        links: readShortLinks(image),
    };

    return cache;
}

/** Runs `task` only after all previously queued short-link writes have settled. */
function withWriteLock<T>(task: () => Promise<T>): Promise<T> {
    const run = writeQueue.then(task, task);

    writeQueue = run.then(
        () => undefined,
        () => undefined
    );

    return run;
}

/** Resolves a short link id to its target url, or `null` if unknown. */
export async function getShortLinkUrl(id: string): Promise<string | null> {
    const freshCache = await ensureCacheFresh();

    return freshCache?.links.get(id) ?? null;
}

/**
 * Adds a new short link and returns its newly assigned id. The path lock is the one of
 * obsidian-sqlite_query, so an edit of the database at the same time fails instead of losing
 * this link.
 */
export async function createShortLink(targetUrl: string): Promise<string> {
    return await withWriteLock(() => {
        const execution = createCommandExecution();

        return withExclusiveFileWrite({
            path: SHORT_LINKS_FILE_PATH,
            execution,
            run: async () => {
                // Read again: the cache may be older than the file, and the whole file is written back.
                cache = null;
                const current = await ensureCacheFresh();
                const id = generateUniqueShortLinkId(current?.links ?? new Map());
                const image = addShortLink(current?.image ?? createShortLinksDatabase(), {
                    id,
                    url: targetUrl,
                });

                if (current === null) {
                    const linksDirectory = dirname(SHORT_LINKS_FILE_PATH);

                    await mkdir(linksDirectory, { recursive: true });
                    await createFileIfNotExists({
                        absolutePath: SHORT_LINKS_FILE_PATH,
                        content: image,
                        signal: undefined,
                    });
                } else {
                    await replaceFileAtomically({
                        absolutePath: SHORT_LINKS_FILE_PATH,
                        content: image,
                        signal: undefined,
                    });
                }

                cache = null;

                return id;
            },
        });
    });
}
