import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';

import type { VaultFileManager } from '../vault-store/VaultFileManager';

import { acceptDiskDifferences } from './acceptDiskDifferences';
import { type DiskDifference, findDiskDifferences } from './findDiskDifferences';
import { readDiskEntries } from './readDiskEntries';
import type { ServerIndex } from './ServerIndex';

/**
 * - `full` reads the contents of every file, and a missing file is lost: the devices must send it again.
 * - `quick` finds the changes that `ob` makes while it runs: it reads only the files with another size or modification
 *   time, and a missing file is deleted.
 */
export type DiskCheckType = 'full' | 'quick';

/**
 * Makes the index the same as the disk. Fails and changes nothing when the disk cannot be read, or when a file with a
 * difference is being written now. The next check tries again. Returns the differences that were there.
 */
export async function checkDisk({
    type, index, files, execution,
}: {
    type: DiskCheckType;
    index: ServerIndex;
    files: VaultFileManager;
    execution: CommandExecution;
}): Promise<DiskDifference[]> {
    const indexRows = index.getAllRows();
    const trustedRows = type === 'full' ? [] : indexRows;
    const diskEntries = await readDiskEntries({
        files,
        knownEntries: new Map(trustedRows.map(({ path, entry }) => [
            path,
            entry,
        ])),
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

            acceptDiskDifferences({
                index,
                differences,
                missingFileMeaning: type === 'full' ? 'lost' : 'deleted',
            });

            return differences;
        },
    });
}
