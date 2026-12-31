import { randomBytes } from 'node:crypto';
import type { Stats } from 'node:fs';
import {
    chmod, constants, copyFile, link, open, rename, rm, stat, utimes,
} from 'node:fs/promises';
import {
    basename, dirname, join,
} from 'node:path';

import { isNotFoundError } from '../../Error/isNotFoundError/isNotFoundError';
import type { AbsolutePath } from '../../../types/Path/AbsolutePath';

const PERMISSION_BITS = 0o7777;

/**
 * Dot-prefixed with a `.tmp` extension,
 * so file watchers and sync tools that look for a known extension ignore it during the brief
 * moment it exists. Random, so two writes never share one.
 */
function temporaryFilePath(absolutePath: AbsolutePath): AbsolutePath {
    const directory = dirname(absolutePath);

    return join(directory, `.${basename(absolutePath)}.${randomBytes(6).toString('hex')}.tmp`);
}

/** Publish a copy with the source permissions, even across mounts. */
export async function copyFileAtomically(fromPath: AbsolutePath, toPath: AbsolutePath): Promise<void> {
    const temporaryPath = temporaryFilePath(toPath);

    await copyFile(fromPath, temporaryPath, constants.COPYFILE_EXCL);

    try {
        await rename(temporaryPath, toPath);
    } catch (error) {
        await rm(temporaryPath, { force: true });
        throw error;
    }
}

async function writeTemporaryFile({
    absolutePath, content, mode, signal,
}: {
    absolutePath: AbsolutePath;
    content: string | Uint8Array;
    mode: number | undefined;
    signal: AbortSignal | undefined;
}): Promise<AbsolutePath> {
    signal?.throwIfAborted();
    const temporaryPath = temporaryFilePath(absolutePath);

    // Reserve exclusively before writing: cleanup never removes another writer's file.
    const handle = await open(temporaryPath, 'wx', mode);

    try {
        if (mode !== undefined) {
            // Apply the exact mode before writing, even if the umask removed owner permissions.
            await handle.chmod(mode);
        }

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

/** The last step before the file is published. Returns its size and times. */
async function setModificationTime(path: AbsolutePath, modifiedAt: Date | undefined): Promise<Stats> {
    if (modifiedAt !== undefined) {
        await utimes(path, modifiedAt, modifiedAt);
    }

    return stat(path);
}

/**
 * Swaps the new content in with a rename, so a crash never leaves a half-written file.
 * By default the file keeps its permission bits.
 * Returns the size and times of the written version, even if another program changes the file right after it.
 */
export async function replaceFileAtomically({
    absolutePath, content, mode, modifiedAt, signal,
}: {
    absolutePath: AbsolutePath;
    content: string | Uint8Array;
    /** Permissions from creation, so the temporary file also has the requested access. */
    mode?: number;
    /** Another modification time than now, for a file that was changed somewhere else. */
    modifiedAt: Date | undefined;
    /** Cancels the write; checked before the rename, so a cancelled write leaves the file as it was. */
    signal: AbortSignal | undefined;
}): Promise<Stats> {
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

        const stats = await setModificationTime(temporaryPath, modifiedAt);

        signal?.throwIfAborted();
        await rename(temporaryPath, absolutePath);

        return stats;
    } catch (error) {
        await rm(temporaryPath, { force: true });
        throw error;
    }
}

/**
 * Creates the file only if nothing exists at the path, and fails with `EEXIST` otherwise.
 * `link` never overwrites, which makes "fail if it already exists" a single atomic step,
 * and the file appears with its full content at once.
 * Returns the size and times of the written version, like `replaceFileAtomically`.
 */
export async function createFileIfNotExists({
    absolutePath, content, modifiedAt, signal,
}: {
    absolutePath: AbsolutePath;
    content: string | Uint8Array;
    /** The same as in `replaceFileAtomically`. */
    modifiedAt: Date | undefined;
    /** Cancels the write; checked before the link, so a cancelled write creates nothing. */
    signal: AbortSignal | undefined;
}): Promise<Stats> {
    const temporaryPath = await writeTemporaryFile({
        absolutePath,
        content,
        mode: undefined,
        signal,
    });

    try {
        const stats = await setModificationTime(temporaryPath, modifiedAt);

        signal?.throwIfAborted();
        await link(temporaryPath, absolutePath);

        return stats;
    } finally {
        await rm(temporaryPath, { force: true });
    }
}
