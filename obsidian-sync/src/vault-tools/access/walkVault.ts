import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';

import type { VaultFolderEntry } from '../../vault-store/VaultFileManager';
import type { VaultToolsConfig } from '../vaultToolsConfig';

import {
    assertVisibleFolder, isExcludedFolder, isVisibleFile, normalizeVaultPath,
} from './vaultAccess';

export type PathError = {
    path: string;
    message: string;
};

export type VaultWalk = {
    /** Vault-relative paths of every visible file, sorted. */
    files: string[];
    /** Folders that could not be read, so the caller can tell the scan was incomplete. */
    errors: PathError[];
};

/** The order people expect in a file list; `YYYY-MM-DD` names still sort by date. */
function comparePaths(a: string, b: string): number {
    return a.localeCompare(b);
}

/** The visible direct children of a folder, folders first, then files, each sorted by path. */
export async function listFolder(config: VaultToolsConfig, folder: string, execution: CommandExecution): Promise<VaultFolderEntry[]> {
    folder = normalizeVaultPath(folder);
    assertVisibleFolder(config, folder);

    const entries = await config.files.listFolder({
        folder,
        execution,
    });
    const visibleEntries = entries.filter(({ path, type }) => type === 'folder' ? !isExcludedFolder(config, path) : isVisibleFile(config, path));

    return visibleEntries.sort((a, b) => {
        if (a.type !== b.type) {
            if (a.type === 'folder') {
                return -1;
            }

            return 1;
        }

        return comparePaths(a.path, b.path);
    });
}

/** Every visible file below `folder`, at any depth. */
export async function walkVault(config: VaultToolsConfig, folder: string, execution: CommandExecution): Promise<VaultWalk> {
    folder = normalizeVaultPath(folder);
    assertVisibleFolder(config, folder);

    // A folder that vanishes mid-walk is normal while sync runs; it is reported, not thrown.
    const { files, errors } = await config.files.list({
        folder,
        filters: {
            includeFolder: (path) => !isExcludedFolder(config, path),
            includeFile: (path) => isVisibleFile(config, path),
        },
        execution,
    });

    return {
        files: files.sort(comparePaths),
        errors: errors.map(({ path, error }) => {
            return {
                path,
                message: stringifyUnknownError(error),
            };
        }),
    };
}
