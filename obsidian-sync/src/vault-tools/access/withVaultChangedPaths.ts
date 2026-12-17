import {
    isAbsolute, relative, sep,
} from 'node:path';

import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';

/** The vault path of an absolute path inside the vault; any other path stays as it is. */
function toVaultPath(root: string, path: string): string {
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
export function withVaultChangedPaths(root: string, execution: CommandExecution): CommandExecution {
    return {
        ...execution,
        changedPath: (path) => {
            const vaultPath = toVaultPath(root, path);

            execution.changedPath(vaultPath);
        },
    };
}
