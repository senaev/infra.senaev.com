import { CommandError } from 'senaev-utils/src/commands/CommandError';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { MAX_EDITABLE_TEXT_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';

import type { VaultFileManager } from './VaultFileManager';

/** The text of a file small enough to edit, or `undefined` when there is no such file. */
export async function readTextIfExists({
    files, path, execution,
}: {
    files: Pick<VaultFileManager, 'readText'>;
    path: RelativePath;
    execution: CommandExecution;
}): Promise<string | undefined> {
    try {
        return await files.readText({
            path,
            maxBytes: MAX_EDITABLE_TEXT_FILE_BYTES,
            execution,
        });
    } catch (error) {
        execution.throwIfAborted();
        if (error instanceof CommandError && error.code === 'not_found') {
            return undefined;
        }

        throw error;
    }
}
