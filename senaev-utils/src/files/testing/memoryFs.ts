import type * as NodeFs from 'node:fs';
import type * as NodeFsPromises from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

import { fs } from 'memfs';

type MkdirOptions = Parameters<typeof NodeFs.mkdirSync>[1];

// memfs accepts the options of Node; only its own types are narrower.
const memoryMkdirSync = fs.mkdirSync as (path: NodeFs.PathLike, options?: MkdirOptions) => void;
const memoryMkdir = fs.promises.mkdir as (path: NodeFs.PathLike, options?: MkdirOptions) => Promise<unknown>;

function isRecursive(options: MkdirOptions): boolean {
    return typeof options === 'object' && options !== null && options.recursive === true;
}

/**
 * Node returns the first folder that `mkdir -p` created, memfs the last one. Node also fails
 * with EEXIST when the path is a file, where memfs succeeds.
 */
function firstMissingFolder(path: NodeFs.PathLike): string | undefined {
    const pathText = String(path);
    const target = resolve(pathText);
    let missing: string | undefined;

    if (fs.existsSync(target) && !fs.statSync(target).isDirectory()) {
        throw Object.assign(new Error(`EEXIST: file already exists, mkdir '${target}'`), {
            code: 'EEXIST',
            syscall: 'mkdir',
            path: target,
        });
    }

    for (let folder = target; !fs.existsSync(folder); folder = dirname(folder)) {
        missing = folder;
    }

    return missing;
}

function mkdirSync(path: NodeFs.PathLike, options?: MkdirOptions): string | undefined {
    if (!isRecursive(options)) {
        memoryMkdirSync(path, options);

        return undefined;
    }

    const missing = firstMissingFolder(path);

    memoryMkdirSync(path, options);

    return missing;
}

async function mkdir(path: NodeFs.PathLike, options?: MkdirOptions): Promise<string | undefined> {
    if (!isRecursive(options)) {
        await memoryMkdir(path, options);

        return undefined;
    }

    const missing = firstMissingFolder(path);

    await memoryMkdir(path, options);

    return missing;
}

/** node:fs/promises on top of the memfs volume. */
export const memoryFsPromises = {
    ...fs.promises,
    mkdir,
} as unknown as typeof NodeFsPromises;

/** node:fs on top of the memfs volume, for tests that must not touch the disk. */
export const memoryFs = {
    ...fs,
    mkdirSync,
    promises: memoryFsPromises,
} as unknown as typeof NodeFs;
