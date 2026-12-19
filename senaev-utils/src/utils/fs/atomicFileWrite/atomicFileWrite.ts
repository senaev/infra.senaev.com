import { randomBytes } from 'node:crypto';
import {
    chmod, link, open, rename, rm, stat,
} from 'node:fs/promises';
import {
    basename, dirname, join,
} from 'node:path';

import { isNotFoundError } from '../../Error/isNotFoundError/isNotFoundError';
import type { AbsolutePath } from '../../../types/Path/AbsolutePath';

const PERMISSION_BITS = 0o7777;

/**
 * Writes the content to a new file next to the target. Dot-prefixed with a `.tmp` extension,
 * so file watchers and sync tools that look for a known extension ignore it during the brief
 * moment it exists. Random, so two writes never share one.
 */
async function writeTemporaryFile({
    absolutePath, content, signal, mode,
}: {
    absolutePath: AbsolutePath;
    content: string | Uint8Array;
    mode?: number | undefined;
    signal: AbortSignal | undefined;
}): Promise<AbsolutePath> {
    signal?.throwIfAborted();
    const directory = dirname(absolutePath);
    const temporaryPath = join(
        directory,
        `.${basename(absolutePath)}.${randomBytes(6).toString('hex')}.tmp`
    );

    // Reserve exclusively before writing: cleanup never removes another writer's file.
    const handle = await open(temporaryPath, 'wx', mode);

    try {
        signal?.throwIfAborted();
        await handle.writeFile(content, {
            encoding: 'utf8',
            ...signal === undefined ? {} : { signal },
        });
        signal?.throwIfAborted();
        await handle.close();
    } catch (error) {
        try {
            await handle.close();
        } finally {
            await rm(temporaryPath, { force: true });
        }

        throw error;
    }

    return temporaryPath;
}

/** The permission bits of an existing file, so a script stays executable after a rewrite. */
async function copyFileMode({
    fromPath, toPath,
}: {
    fromPath: AbsolutePath;
    toPath: AbsolutePath;
}): Promise<void> {
    try {
        await chmod(toPath, (await stat(fromPath)).mode & PERMISSION_BITS);
    } catch (error) {
        if (!isNotFoundError(error)) {
            throw error;
        }
    }
}

/**
 * Swaps the new content in with a rename, so a crash never leaves a half-written file.
 * By default the file keeps its permission bits.
 */
export async function replaceFileAtomically({
    absolutePath, content, signal, mode,
}: {
    absolutePath: AbsolutePath;
    content: string | Uint8Array;
    /** Set permissions at creation (subject to umask) and skip copying the old mode. */
    mode?: number;
    /** Cancels the write; checked before the rename, so a cancelled write leaves the file as it was. */
    signal: AbortSignal | undefined;
}): Promise<void> {
    const temporaryPath = await writeTemporaryFile({
        absolutePath,
        content,
        mode,
        signal,
    });

    try {
        if (mode === undefined) {
            await copyFileMode({
                fromPath: absolutePath,
                toPath: temporaryPath,
            });
        }

        signal?.throwIfAborted();
        await rename(temporaryPath, absolutePath);
    } catch (error) {
        await rm(temporaryPath, { force: true });
        throw error;
    }
}

/**
 * Creates the file only if nothing exists at the path, and fails with `EEXIST` otherwise.
 * `link` never overwrites, which makes "fail if it already exists" a single atomic step,
 * and the file appears with its full content at once.
 */
export async function createFileIfNotExists({
    absolutePath, content, signal,
}: {
    absolutePath: AbsolutePath;
    content: string | Uint8Array;
    /** Cancels the write; checked before the link, so a cancelled write creates nothing. */
    signal: AbortSignal | undefined;
}): Promise<void> {
    const temporaryPath = await writeTemporaryFile({
        absolutePath,
        content,
        signal,
    });

    try {
        signal?.throwIfAborted();
        await link(temporaryPath, absolutePath);
    } finally {
        await rm(temporaryPath, { force: true });
    }
}
