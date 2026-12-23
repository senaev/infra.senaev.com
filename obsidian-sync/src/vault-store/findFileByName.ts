import { posix } from 'node:path';

import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { isCommandErrorWithCode } from 'senaev-utils/src/commands/isCommandErrorWithCode';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';

import type { VaultFileManager } from './VaultFileManager';

/**
 * The path of the file called exactly `name` anywhere below `folder`, or `undefined` when there is no
 * such file or folder. Of several files with the name, the one whose path sorts first.
 */
export async function findFileByName({
    files, folder, name, execution,
}: {
    files: Pick<VaultFileManager, 'list'>;
    folder: RelativePath;
    name: string;
    execution: CommandExecution;
}): Promise<RelativePath | undefined> {
    try {
        const { files: paths } = await files.list({
            folder,
            filters: { includeFile: (path) => posix.basename(path) === name },
            execution,
        });

        return paths.sort()[0];
    } catch (error) {
        execution.throwIfAborted();
        if (isCommandErrorWithCode(error, 'not_found')) {
            return undefined;
        }

        throw error;
    }
}
