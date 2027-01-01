import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';

import type { VaultStore } from '../vault-store/VaultStore';
import type { VaultWriteOperation } from '../vault-store/vaultStoreMetrics';
import type { ServerIndex } from '../vault-store/ServerIndex';

import { acceptDiskDifferences } from './acceptDiskDifferences';
import {
    type DiskDifference, type DiskDifferenceKind, findDiskDifferences,
} from './findDiskDifferences';
import { readDiskEntries } from './readDiskEntries';

const OPERATIONS: Record<DiskDifferenceKind, VaultWriteOperation> = {
    missing: 'remove',
    new: 'create',
    changed: 'replace',
};

/**
 * Reads the contents of every file from the disk, and makes the index the same as the disk. A file with a difference
 * also leaves the memory, and the listeners of the store get it. Fails and changes nothing when the disk cannot be
 * read, or when a file with a difference is being written now. The next check tries again. Returns the differences that
 * were there.
 */
export async function checkDisk({
    index, store, execution,
}: {
    index: ServerIndex;
    store: Pick<VaultStore, 'createFileManagerForSource' | 'forDiskCheck'>;
    execution: CommandExecution;
}): Promise<DiskDifference[]> {
    const indexRows = index.getAllRows();
    const diskEntries = await readDiskEntries({
        store,
        knownEntries: new Map(),
        execution,
    });
    const paths = findDiskDifferences({
        indexRows,
        diskEntries,
    }).map(({ path }) => path);

    if (paths.length === 0) {
        return [];
    }

    const acceptedDifferences = await store.createFileManagerForSource('sync').runWithoutOtherWrites({
        paths,
        execution,
        // The service could have written these files since the first comparison, so it is made again.
        run: async () => {
            const currentDiskEntries = await readDiskEntries({
                store,
                knownEntries: diskEntries,
                execution,
            });
            const checkedPaths = new Set(paths);
            const differences = findDiskDifferences({
                indexRows: index.getAllRows(),
                diskEntries: currentDiskEntries,
            }).filter(({ path }) => checkedPaths.has(path));
            const differentPaths = differences.map(({ path }) => path);

            store.forDiskCheck.forgetContents(differentPaths);
            acceptDiskDifferences({
                index,
                differences,
            });

            return differences;
        },
    });

    // Only now, because a listener can read the file, and a read fails while the paths are locked.
    for (const { path, kind } of acceptedDifferences) {
        store.forDiskCheck.reportChange(path, OPERATIONS[kind]);
    }

    return acceptedDifferences;
}
