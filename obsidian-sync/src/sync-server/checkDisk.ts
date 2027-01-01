import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';

import type { VaultFileManager } from '../vault-store/VaultFileManager';
import type { VaultWriteOperation } from '../vault-store/vaultStoreMetrics';

import { acceptDiskDifferences } from './acceptDiskDifferences';
import { type DiskDifference, findDiskDifferences } from './findDiskDifferences';
import { readDiskEntries } from './readDiskEntries';
import type { ServerIndex } from './ServerIndex';

function getOperation({ expected, actual }: DiskDifference): VaultWriteOperation {
    if (actual === null) {
        return 'remove';
    }

    if (expected === null) {
        return 'create';
    }

    return 'replace';
}

/**
 * Reads the contents of every file from the disk, and makes the index the same as the disk. A file with a difference
 * also leaves the memory, and the listeners of the store get it. Fails and changes nothing when the disk cannot be
 * read, or when a file with a difference is being written now. The next check tries again. Returns the differences that
 * were there.
 */
export async function checkDisk({
    index, files, execution,
}: {
    index: ServerIndex;
    files: VaultFileManager;
    execution: CommandExecution;
}): Promise<DiskDifference[]> {
    const indexRows = index.getAllRows();
    const diskEntries = await readDiskEntries({
        files,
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

    const acceptedDifferences = await files.runWithoutOtherWrites({
        paths,
        execution,
        // The service could have written these files since the first comparison, so it is made again.
        run: async () => {
            const currentDiskEntries = await readDiskEntries({
                files,
                knownEntries: diskEntries,
                execution,
            });
            const checkedPaths = new Set(paths);
            const differences = findDiskDifferences({
                indexRows: index.getAllRows(),
                diskEntries: currentDiskEntries,
            }).filter(({ path }) => checkedPaths.has(path));
            const differentPaths = differences.map(({ path }) => path);

            files.forgetContents(differentPaths);
            acceptDiskDifferences({
                index,
                differences,
            });

            return differences;
        },
    });

    // Only now, because a listener can read the file, and a read fails while the paths are locked.
    for (const difference of acceptedDifferences) {
        const operation = getOperation(difference);

        files.reportDiskChange(difference.path, operation);
    }

    return acceptedDifferences;
}
