import type { SyncFile } from 'senaev-utils/src/obsidianSync/SyncApi';
import { isSyncedFile } from 'senaev-utils/src/obsidianSync/syncedPaths';
import type { Bytes } from 'senaev-utils/src/types/Bytes/Bytes';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';

import { logger } from '../logger';
import type { VaultSource } from '../vault-store/vaultStoreMetrics';

import type { ServerIndex } from './ServerIndex';

type IndexWrite = {
    index: ServerIndex;
    path: RelativePath;
    source: VaultSource;
};

function getFolders(path: RelativePath): RelativePath[] {
    const folderNames = path.split('/').slice(0, -1);

    return folderNames.map((_, index) => folderNames.slice(0, index + 1).join('/'));
}

function logSavedPath({
    index, path, source,
}: IndexWrite, message: string): void {
    logger.info({
        source,
        ...index.getRow(path),
    }, message);
}

/** After the store has created or changed the file, also with new folders. */
export function saveWrittenFileToIndex({
    index, path, source, file,
}: IndexWrite & { file: SyncFile & { size: Bytes } }): void {
    if (!isSyncedFile(path)) {
        return;
    }

    const known = index.getRow(path)?.entry;
    const isKnownFile = known?.type === 'file';
    const newFolders = getFolders(path).filter((folder) => index.getRow(folder)?.entry.type !== 'folder');

    index.saveChanges([
        ...newFolders.map((folder) => {
            return {
                path: folder,
                entry: { type: 'folder' as const },
            };
        }),
        {
            path,
            entry: {
                ...file,
                // A write replaces the file with a new one, and then the disk has the time of the write.
                createdAt: isKnownFile ? Math.min(known.createdAt, file.createdAt) : file.createdAt,
            },
        },
    ]);

    for (const folder of newFolders) {
        logSavedPath({
            index,
            path: folder,
            source,
        }, '🆕 Created by the service');
    }

    logSavedPath({
        index,
        path,
        source,
    }, isKnownFile ? '✏️ Changed by the service' : '🆕 Created by the service');
}

/** Before the store removes the file, so a file that is in the index and not on the disk was lost, not deleted. */
export function saveDeletionToIndex(write: IndexWrite): void {
    const { index, path } = write;

    if (!isSyncedFile(path)) {
        return;
    }

    index.saveChanges([
        {
            path,
            entry: { type: 'deleted' },
        },
    ]);
    logSavedPath(write, '🗑️ Deleted by the service');
}
