import {
    lstat, mkdir, readlink, symlink, unlink,
} from 'node:fs/promises';
import { dirname } from 'node:path';

import { isNotFoundError } from '../../Error/isNotFoundError/isNotFoundError';

/** Checks the stored symlink target, even when the target is missing. */
async function isSymlinkTo(symlinkPath: string, target: string): Promise<boolean> {
    try {
        const stats = await lstat(symlinkPath);

        if (!stats.isSymbolicLink()) {
            return false;
        }

        const symlinkTarget = await readlink(symlinkPath);

        return symlinkTarget === target;
    } catch (error) {
        if (isNotFoundError(error)) {
            return false;
        }

        throw error;
    }
}

/** Creates the symlink, replacing an existing file or symlink when needed. */
export async function ensureSymlink(symlinkPath: string, target: string): Promise<void> {
    if (await isSymlinkTo(symlinkPath, target)) {
        return;
    }

    const parentDirectory = dirname(symlinkPath);

    await mkdir(parentDirectory, {
        recursive: true,
        mode: 0o700,
    });

    try {
        await unlink(symlinkPath);
    } catch (error) {
        if (!isNotFoundError(error)) {
            throw error;
        }
    }

    await symlink(target, symlinkPath);
}
