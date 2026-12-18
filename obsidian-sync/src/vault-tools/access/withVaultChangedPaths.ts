import {
    isAbsolute, relative, sep,
} from 'node:path';

import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import type { AbsolutePath } from 'senaev-utils/src/types/Path/AbsolutePath';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';

/** The vault path of an absolute path inside the vault; any other path stays as it is. */
function toVaultPath(root: AbsolutePath, path: AbsolutePath | RelativePath): AbsolutePath | RelativePath {
    if (!isAbsolute(path)) {
        return path;
    }

    const vaultPath = relative(root, path);

    if (vaultPath === '' || vaultPath.startsWith('..') || isAbsolute(vaultPath)) {
        return path;
    }

    return vaultPath.split(sep).join('/');
}

/**
 * The execution of a vault command, which reports each changed file by its vault path, as the
 * agent sees it, also when the command (e.g. `updateTextFileExclusively`) reports the absolute path.
 */
export function withVaultChangedPaths(root: AbsolutePath, execution: CommandExecution): CommandExecution {
    return {
        ...execution,
        updateChangedFilesList: (path) => {
            const vaultPath = toVaultPath(root, path);

            execution.updateChangedFilesList(vaultPath);
        },
    };
}
