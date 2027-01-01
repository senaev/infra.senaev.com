import { lstat } from 'node:fs/promises';
import { join } from 'node:path';

import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import type { AbsolutePath } from 'senaev-utils/src/types/Path/AbsolutePath';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';
import { isNotFoundError } from 'senaev-utils/src/utils/Error/isNotFoundError/isNotFoundError';
import {
    walkDirectory, type WalkDirectoryError, type WalkDirectoryFilters,
} from 'senaev-utils/src/utils/fs/walkDirectory/walkDirectory';

import type { VaultChange } from './VaultFileManager';
import type { VaultListedFile } from './VaultFileTree';
import type { VaultMemory } from './VaultMemory';
import type { VaultWriteOperation } from './vaultStoreMetrics';

type VaultDiskFile = VaultListedFile & {
    createdAt: Date;
};

/**
 * Only for the check of the disk, which finds the changes that other programs made. The features of the service use
 * `VaultFileManager`. Created by `VaultStore`.
 */
export class VaultStoreForDiskCheck {
    private readonly root: AbsolutePath;
    private readonly memory: VaultMemory;
    private readonly notifyChange: (change: VaultChange) => void;

    public constructor({
        root, memory, notifyChange,
    }: {
        root: AbsolutePath;
        memory: VaultMemory;
        notifyChange: (change: VaultChange) => void;
    }) {
        this.root = root;
        this.memory = memory;
        this.notifyChange = notifyChange;
    }

    /** Reads the whole vault from the disk, to compare it with the index. A file that disappears meanwhile is left out. */
    public async list({ filters, execution }: {
        filters: WalkDirectoryFilters;
        execution: CommandExecution;
    }): Promise<{ files: VaultDiskFile[]; folders: RelativePath[]; errors: WalkDirectoryError[] }> {
        const {
            files: paths, folders, errors,
        } = await walkDirectory(this.root, '', filters, execution);
        const files: VaultDiskFile[] = [];

        for (const path of paths) {
            execution.throwIfAborted();
            const absolutePath = join(this.root, path);

            try {
                const stats = await lstat(absolutePath);

                if (stats.isFile()) {
                    files.push({
                        path,
                        size: stats.size,
                        createdAt: stats.birthtime,
                        modifiedAt: stats.mtime,
                    });
                }
            } catch (error) {
                if (!isNotFoundError(error)) {
                    throw error;
                }
            }
        }

        return {
            files,
            folders,
            errors,
        };
    }

    /** For files that another program changed on the disk: the next read of each one reads the disk. */
    public forgetContents(paths: readonly RelativePath[]): void {
        paths.forEach((path) => this.memory.forget(path));
    }

    /** Tells the listeners of the store about a change that another program made on the disk. */
    public reportChange(path: RelativePath, operation: VaultWriteOperation): void {
        this.notifyChange({
            path,
            operation,
            source: 'sync',
        });
    }
}
