import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';

import type { VaultFileManager } from '../vault-store/VaultFileManager';

import { acceptDiskDifferences } from './acceptDiskDifferences';
import { type DiskDifference, findDiskDifferences } from './findDiskDifferences';
import { readDiskEntries } from './readDiskEntries';
import type { ServerIndex } from './ServerIndex';

/**
 * Reads the contents of every file from the disk, and makes the index the same as the disk. A file with a difference
 * also leaves the memory. Fails and changes nothing when the disk cannot be read, or when a file with a difference is
 * being written now. The next check tries again. Returns the differences that were there.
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

    return files.runWithoutOtherWrites({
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
}
