import { posix } from 'node:path';

import { CommandError } from 'senaev-utils/src/commands/CommandError';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';

import type { VaultFileManager } from './VaultFileManager';

/**
 * The path of the file called exactly `name` anywhere below `folder`. Of several files with the name,
 * the one whose path sorts first. Fails with `not_found` when there is no such file or folder.
 * `includeFolder` gets the path of each folder on the way; `false` skips it with everything below.
 */
export async function findFileByName({
    files, folder, includeFolder, name, execution,
}: {
    files: Pick<VaultFileManager, 'list'>;
    folder: RelativePath;
    includeFolder: (path: RelativePath) => boolean;
    name: string;
    execution: CommandExecution;
}): Promise<RelativePath> {
    const { files: foundFiles } = await files.list({
        folder,
        filters: {
            includeFolder,
            includeFile: (path) => posix.basename(path) === name,
        },
        execution,
    });
    const [path] = foundFiles.map((file) => file.path).sort();

    if (path === undefined) {
        throw new CommandError('not_found', `There is no file called "${name}" in "${folder}"`);
    }

    return path;
}
