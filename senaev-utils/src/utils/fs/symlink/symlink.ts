import {
    lstat, mkdir, readlink, rm, symlink,
} from 'node:fs/promises';
import { dirname } from 'node:path';

import { isNotFoundError } from '../../Error/isNotFoundError/isNotFoundError';

/** Checks the stored symlink target, even when the target is missing. */
export async function isLinkTo(linkPath: string, target: string): Promise<boolean> {
    try {
        const stats = await lstat(linkPath);

        if (!stats.isSymbolicLink()) {
            return false;
        }

        const linkTarget = await readlink(linkPath);

        return linkTarget === target;
    } catch (error) {
        if (isNotFoundError(error)) {
            return false;
        }

        throw error;
    }
}

/** Creates missing parent directories and replaces a file or symlink at the given path. */
export async function replaceWithLink(linkPath: string, target: string): Promise<void> {
    const parentDirectory = dirname(linkPath);

    await mkdir(parentDirectory, {
        recursive: true,
        mode: 0o700,
    });
    await rm(linkPath, { force: true });
    await symlink(target, linkPath);
}
