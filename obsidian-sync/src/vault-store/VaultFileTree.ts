import { posix } from 'node:path';

import type { Bytes } from 'senaev-utils/src/types/Bytes/Bytes';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';

import type { ServerIndex, ServerIndexRow } from '../sync-server/ServerIndex';

export type VaultFileStats = {
    size: Bytes;
    modifiedAt: Date;
};

export type VaultFolderEntry = {
    path: RelativePath;
    type: 'folder' | 'file';
};

function getParentFolder(path: RelativePath): RelativePath {
    const folder = posix.dirname(path);

    return folder === '.' ? '' : folder;
}

/**
 * Every synced file and folder of the vault, in memory, so a list does not read the disk. It is made from the index,
 * which each write updates and the check of the disk corrects. After a change of the index it is made again.
 */
export class VaultFileTree {
    private readonly index: ServerIndex;
    /** `null` after a change of the index. */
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

    private getRows(): readonly ServerIndexRow[] {
        this.rows ??= this.index.getAllRows();

        return this.rows;
    }
}
