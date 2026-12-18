import {
    mkdir, realpath, stat,
} from 'node:fs/promises';
import {
    join, posix, relative,
} from 'node:path';

import type { CommandExecution } from '../commands/CommandExecution';
import { isNotFoundError } from '../utils/Error/isNotFoundError/isNotFoundError';
import { invalidArguments, CommandError } from '../commands/CommandError';
import type { AbsolutePath } from '../types/Path/AbsolutePath';
import type { RelativePath } from '../types/Path/RelativePath';

/**
 * Turns a path from a tool argument into a clean root-relative POSIX path, `''` for the
 * root. A leading `/` is read as the root, preserving the root-relative convention. Anything that climbs out of the root is rejected.
 */
export function normalizeRootRelativePath({
    input, field, rootName,
}: {
    input: string;
    field: string;
    /** What the root is called in the error message, e.g. "vault" or "project". */
    rootName: string;
}): RelativePath {
    if (input.includes('\0') || input.includes('\\')) {
        throw invalidArguments(`"${field}" contains a forbidden character`);
    }

    const normalized = posix.normalize(`./${input.trim().replace(/^\/+/, '')}`).replace(/\/+$/, '');

    if (normalized === '..' || normalized.startsWith('../')) {
        throw new CommandError('forbidden_path', `"${field}" points outside the ${rootName}`);
    }

    return normalized === '.' ? '' : normalized;
}

/**
 * Proves that the absolute path really is `<root>/<relativePath>` with no symlink anywhere
 * on the way, and returns it. Comparing real paths is the only check that catches a symlink
 * placed inside the root, because the requested path looks innocent either way.
 */
export async function assertNoSymlinkOnPath({
    root, relativePath, execution,
}: {
    root: AbsolutePath;
    relativePath: RelativePath;
    execution: CommandExecution;
}): Promise<AbsolutePath> {
    await execution.checkpoint();
    const realRoot = await realpath(root);
    const absolutePath = join(root, relativePath);
    const realPath = await realpath(absolutePath);

    execution.throwIfAborted();
    if (realPath !== join(realRoot, relativePath)) {
        throw new CommandError('forbidden_path', `"${relativePath}" goes through a symbolic link, which is not allowed`);
    }

    return absolutePath;
}

function parentOf(relativePath: RelativePath): RelativePath {
    const parent = posix.dirname(relativePath);

    return parent === '.' ? '' : parent;
}

/**
 * Prepares the place for a new file: checks the deepest folder that already exists for
 * symlinks, then creates the missing folders below it, and returns the absolute path of the
 * file. Whether the file itself already exists is left to the exclusive write, which is the
 * only race-free check.
 */
export async function prepareNewFilePath({
    root, relativePath, execution,
}: {
    root: AbsolutePath;
    relativePath: RelativePath;
    execution: CommandExecution;
}): Promise<AbsolutePath> {
    const parent = parentOf(relativePath);
    let existingAncestor = parent;

    for (;;) {
        await execution.checkpoint();
        try {
            const absolutePath = await assertNoSymlinkOnPath({
                root,
                relativePath: existingAncestor,
                execution,
            });

            if (!(await stat(absolutePath)).isDirectory()) {
                throw new CommandError('forbidden_path', `"${existingAncestor}" is a file, not a folder`);
            }

            break;
        } catch (error) {
            if (!isNotFoundError(error) || existingAncestor === '') {
                throw error;
            }

            existingAncestor = parentOf(existingAncestor);
        }
    }

    execution.throwIfAborted();
    const joinedPath = join(root, parent);
    const created = await mkdir(joinedPath, { recursive: true });

    if (created !== undefined) {
        const createdRelativePath = relative(root, created);

        execution.updateChangedFilesList(createdRelativePath);
    }

    execution.throwIfAborted();

    return join(root, relativePath);
}
