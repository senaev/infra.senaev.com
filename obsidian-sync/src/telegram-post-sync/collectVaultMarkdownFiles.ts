import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';

import type { VaultFileManager } from '../vault-store/VaultFileManager';
import type { VaultListedFile } from '../vault-store/VaultFileTree';

import { isIgnoredPath, isSyncableNote } from './ignoredPaths';

/** Every markdown file in the vault, with its size and time. */
export async function collectVaultMarkdownFiles(files: Pick<VaultFileManager, 'list'>): Promise<VaultListedFile[]> {
    const { files: markdownFiles } = await files.list({
        folder: '',
        filters: {
            includeFolder: (path) => !isIgnoredPath(path),
            includeFile: isSyncableNote,
        },
        execution: createCommandExecution(),
    });

    return markdownFiles;
}
