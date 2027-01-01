import { posix } from 'node:path';

import type { Bytes } from 'senaev-utils/src/types/Bytes/Bytes';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';
import type { WalkDirectoryFilters } from 'senaev-utils/src/utils/fs/walkDirectory/walkDirectory';

import type { ServerIndex, ServerIndexRow } from '../sync-server/ServerIndex';

export type VaultFileStats = {
    size: Bytes;
    modifiedAt: Date;
};

export type VaultListedFile = VaultFileStats & {
    path: RelativePath;
};

export type VaultFolderEntry = {
    path: RelativePath;
    type: 'folder' | 'file';
};

export type VaultFileList = {
    files: VaultListedFile[];
    folders: RelativePath[];
};

function getParentFolder(path: RelativePath): RelativePath {
    const folder = posix.dirname(path);

    if (folder === '.') {
        return '';
    }

    return folder;
}

/**
 * Every synced file and folder of the vault, in memory, so a list does not read the disk. It is made from the index,
 * which each write updates and the check of the disk corrects. After a change of the index it is made again.
 */
export class VaultFileTree {
    private readonly index: ServerIndex;
    /** A folder is always before what is in it. `null` after a change of the index. */
    private rows: readonly ServerIndexRow[] | null = null;

    public constructor(index: ServerIndex) {
        this.index = index;
        index.onChange(() => {
            this.rows = null;
        });
    }

    /** `null` when there is no such file. */
    public getFileStats(path: RelativePath): VaultFileStats | null {
        const entry = this.index.getRow(path)?.entry;

        if (entry?.type !== 'file') {
            return null;
        }

        return {
            size: entry.size,
            modifiedAt: new Date(entry.modifiedAt),
        };
    }

    public hasFolder(path: RelativePath): boolean {
        return path === '' || this.index.getRow(path)?.entry.type === 'folder';
    }

    /** What is directly in `folder`. */
    public listFolder(folder: RelativePath): VaultFolderEntry[] {
        const entries: VaultFolderEntry[] = [];

        for (const { path, entry } of this.getRows()) {
            if (entry.type !== 'deleted' && getParentFolder(path) === folder) {
                entries.push({
                    path,
                    type: entry.type,
                });
            }
        }

        return entries;
    }

    /** Everything below `folder`, at any depth. */
    public list(
        folder: RelativePath,
        { includeFolder = () => true, includeFile = () => true }: WalkDirectoryFilters
    ): VaultFileList {
        const includedFolders = new Set([folder]);
        const files: VaultListedFile[] = [];
        const folders: RelativePath[] = [];

        for (const { path, entry } of this.getRows()) {
            const parentFolder = getParentFolder(path);

            if (!includedFolders.has(parentFolder)) {
                continue;
            }

            if (entry.type === 'folder' && includeFolder(path)) {
                includedFolders.add(path);
                folders.push(path);
            } else if (entry.type === 'file' && includeFile(path)) {
                files.push({
                    path,
                    size: entry.size,
                    modifiedAt: new Date(entry.modifiedAt),
                });
            }
        }

        return {
            files,
            folders,
        };
    }

    private getRows(): readonly ServerIndexRow[] {
        this.rows ??= this.index.getAllRows();

        return this.rows;
    }
}
