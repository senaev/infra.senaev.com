import { type CommandExecution, createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { isCommandErrorWithCode } from 'senaev-utils/src/commands/isCommandErrorWithCode';
import { MAX_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';
import { makeAsyncFunctionCallsSimultaneous } from 'senaev-utils/src/utils/makeAsyncFunctionCallsSimultaneous/makeAsyncFunctionCallsSimultaneous';

import type {
    VaultFileManager, VaultFileStats, VaultWrite,
} from '../vault-store/VaultFileManager';
import { hashBytes } from '../vault-tools/access/vaultFiles';
import { SHORT_LINKS_FILE_PATH } from '../vaultPaths';

import { generateUniqueShortLinkId } from './generateUniqueShortLinkId';
import {
    addShortLink, createShortLinksDatabase, readShortLinks,
} from './shortLinksDatabase';

type ShortLinksFiles = Pick<VaultFileManager, 'read' | 'stat' | 'write'>;

type ShortLinksCache = {
    stats: VaultFileStats;
    links: Map<string, string>;
};

export type ShortLinksStore = {
    /** Resolves a short link id to its target url, or `null` if unknown. */
    getUrl: (id: string) => Promise<string | null>;
    /**
     * Adds a new short link and returns its newly assigned id. Fails with `conflict`, and writes
     * nothing, when something else, e.g. obsidian-sqlite_query, changes the database at the same time.
     */
    create: (targetUrl: string) => Promise<string>;
};

/** The result of `read`, or `null` when there is no file. */
async function nullIfNotFound<T>(read: Promise<T>): Promise<T | null> {
    try {
        return await read;
    } catch (error) {
        if (isCommandErrorWithCode(error, 'not_found')) {
            return null;
        }

        throw error;
    }
}

function readImage(files: ShortLinksFiles, execution: CommandExecution): Promise<Uint8Array | null> {
    const reading = files.read({
        path: SHORT_LINKS_FILE_PATH,
        maxBytes: MAX_FILE_BYTES,
        execution,
    });

    return nullIfNotFound(reading);
}

/** Creates the database with the first link, or replaces the version that was read. */
function writeOfImage(existingImage: Uint8Array | null, image: Uint8Array): VaultWrite {
    if (existingImage === null) {
        return {
            operation: 'create',
            path: SHORT_LINKS_FILE_PATH,
            content: image,
        };
    }

    return {
        operation: 'replace',
        path: SHORT_LINKS_FILE_PATH,
        content: image,
        expectedHash: hashBytes(existingImage),
    };
}

async function addLink(files: ShortLinksFiles, targetUrl: string): Promise<string> {
    const execution = createCommandExecution();
    const existingImage = await readImage(files, execution);
    const image = existingImage ?? createShortLinksDatabase();
    const links = readShortLinks(image);
    const id = generateUniqueShortLinkId(links);
    const newImage = addShortLink(image, {
        id,
        url: targetUrl,
    });

    await files.write({
        writes: [writeOfImage(existingImage, newImage)],
        execution,
    });

    return id;
}

export function createShortLinksStore(files: ShortLinksFiles): ShortLinksStore {
    // The links of the database, read again only when the time or the size of the file changes.
    let cache: ShortLinksCache | null = null;

    return {
        getUrl: async (id) => {
            const execution = createCommandExecution();
            const statsReading = files.stat({
                path: SHORT_LINKS_FILE_PATH,
                execution,
            });
            const stats = await nullIfNotFound(statsReading);

            if (stats === null) {
                return null;
            }

            const isCacheFresh = cache !== null && cache.stats.size === stats.size && cache.stats.modifiedAt.getTime() === stats.modifiedAt.getTime();

            if (cache === null || !isCacheFresh) {
                const image = await readImage(files, execution);

                if (image === null) {
                    return null;
                }

                cache = {
                    stats,
                    links: readShortLinks(image),
                };
            }

            return cache.links.get(id) ?? null;
        },
        // One after another: two at once would be based on the same version, and one would fail.
        create: makeAsyncFunctionCallsSimultaneous(async (targetUrl: string) => {
            const id = await addLink(files, targetUrl);

            // Two writes in the same millisecond would look the same to `getUrl`.
            cache = null;

            return id;
        }),
    };
}
