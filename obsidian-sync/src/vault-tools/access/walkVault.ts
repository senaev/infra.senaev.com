import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';

import type { VaultFolderEntry } from '../../vault-store/VaultFileTree';
import type { VaultToolsConfig } from '../vaultToolsConfig';

import {
    assertVisibleFolder, isExcludedFolder, isNotePath, isVisibleFile, normalizeVaultPath,
} from './vaultAccess';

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

/** The sorted paths of every visible file below `folder`, at any depth. */
export async function walkVault(config: VaultToolsConfig, folder: string, execution: CommandExecution): Promise<RelativePath[]> {
    folder = normalizeVaultPath(folder);
    assertVisibleFolder(config, folder);

    const { files } = await config.files.list({
        folder,
        filters: {
            includeFolder: (path) => !isExcludedFolder(config, path),
            includeFile: (path) => isVisibleFile(config, path),
        },
        execution,
    });

    return files.map(({ path }) => path).sort(comparePaths);
}

/** The sorted paths of every visible note below `folder`, at any depth. */
export async function listVisibleNotes({
    config, folder, execution,
}: {
    config: VaultToolsConfig;
    folder: string;
    execution: CommandExecution;
}): Promise<RelativePath[]> {
    const paths = await walkVault(config, folder, execution);

    return paths.filter((path) => isNotePath(config, path));
}
