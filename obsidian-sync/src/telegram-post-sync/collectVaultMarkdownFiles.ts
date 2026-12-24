import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';

import { logger } from '../logger';
import type { VaultFileManager, VaultListedFile } from '../vault-store/VaultFileManager';

import { isIgnoredPath, isSyncableNote } from './ignoredPaths';

/** Every markdown file in the vault, with its size and time. */
export async function collectVaultMarkdownFiles(files: Pick<VaultFileManager, 'listWithStats'>): Promise<VaultListedFile[]> {
    const { files: markdownFiles, errors } = await files.listWithStats({
        folder: '',
        filters: {
            includeFolder: (path) => !isIgnoredPath(path),
            includeFile: isSyncableNote,
        },
        execution: createCommandExecution(),
    });

    // A directory that vanished mid-walk is normal while sync is running, and one we cannot
    // read is not worth failing the whole pass over.
    for (const { path, error } of errors) {
        logger.warn({
            err: error,
            directory: path,
        }, '⚠️ Could not read directory during walk');
    }

    return markdownFiles;
}
