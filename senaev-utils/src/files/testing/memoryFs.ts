import type * as NodeFs from 'node:fs';
import type * as NodeFsPromises from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

import { fs } from 'memfs';

type MkdirOptions = Parameters<typeof NodeFs.mkdirSync>[1];

function isRecursive(options: MkdirOptions): boolean {
    return typeof options === 'object' && options !== null && options.recursive === true;
}

/** Node returns the first folder that `mkdir -p` created, memfs the last one. */
function firstMissingFolder(path: NodeFs.PathLike): string | undefined {
    let missing: string | undefined;

    for (let folder = resolve(String(path)); !fs.existsSync(folder); folder = dirname(folder)) {
        missing = folder;
    }

    return missing;
}

function mkdirSync(path: NodeFs.PathLike, options?: MkdirOptions): string | undefined {
    if (!isRecursive(options)) {
        fs.mkdirSync(path, options);

        return undefined;
    }

    const missing = firstMissingFolder(path);

    fs.mkdirSync(path, options);

    return missing;
}

async function mkdir(path: NodeFs.PathLike, options?: MkdirOptions): Promise<string | undefined> {
    if (!isRecursive(options)) {
        await fs.promises.mkdir(path, options);

        return undefined;
    }

    const missing = firstMissingFolder(path);

    await fs.promises.mkdir(path, options);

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
