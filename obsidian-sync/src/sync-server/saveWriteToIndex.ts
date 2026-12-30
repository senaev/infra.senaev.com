import type { SyncFile } from 'senaev-utils/src/obsidianSync/SyncApi';
import { isSyncedFile, isSyncedFolder } from 'senaev-utils/src/obsidianSync/syncedPaths';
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

function getFoldersNotInIndex(index: ServerIndex, folders: RelativePath[]): RelativePath[] {
    return folders.filter((folder) => index.getRow(folder)?.entry.type !== 'folder');
}

function createFolderChange(path: RelativePath) {
    return {
        path,
        entry: { type: 'folder' as const },
    };
}

function saveDeletion(write: IndexWrite): void {
    const { index, path } = write;

    index.saveChanges([
        {
            path,
            entry: { type: 'deleted' },
        },
    ]);
    logSavedPath(write, '🗑️ Deleted by the service');
}

/** After the store has created the folder, also with new parent folders. */
export function saveNewFolderToIndex({
    index, path, source,
}: IndexWrite): void {
    if (!isSyncedFolder(path)) {
        return;
    }

    const newFolders = getFoldersNotInIndex(index, [
        ...getFolders(path),
        path,
    ]);
    const changes = newFolders.map(createFolderChange);

    index.saveChanges(changes);

    for (const folder of newFolders) {
        logSavedPath({
            index,
            path: folder,
            source,
        }, '🆕 Created by the service');
    }
}

/** Before the store removes the folder, like `saveDeletionToIndex`. */
export function saveFolderDeletionToIndex(write: IndexWrite): void {
    if (isSyncedFolder(write.path)) {
        saveDeletion(write);
    }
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
    const folders = getFolders(path);
    const newFolders = getFoldersNotInIndex(index, folders);

    index.saveChanges([
        ...newFolders.map(createFolderChange),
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
    if (isSyncedFile(write.path)) {
        saveDeletion(write);
    }
}
