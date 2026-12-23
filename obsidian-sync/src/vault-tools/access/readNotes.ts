import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { MAX_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';
import type { PositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { parallelsLimitPromise } from 'senaev-utils/src/utils/parallelsLimitPromise';

import type { VaultToolsConfig } from '../vaultToolsConfig';

import type { PathError } from './walkVault';

/** How many notes are read at once. */
const PARALLEL_READS = 32 as PositiveInteger;

/**
 * Reads many notes, for a scan of the vault. Both results keep the order of `paths`. A note that
 * cannot be read is reported in `errors`, not thrown.
 *
 * One read at a time took about 14 s on a vault of about 3,800 notes, longer than the 5 s that a
 * tool call waits before it answers with a running operation.
 */
export async function readNotes({
    config,
    paths,
    execution,
}: {
    config: VaultToolsConfig;
    paths: readonly RelativePath[];
    execution: CommandExecution;
}): Promise<{ contents: Map<RelativePath, string>; errors: PathError[] }> {
    const readNote = async (path: RelativePath) => {
        await execution.checkpoint();
        try {
            const content = await config.files.readText({
                path,
                maxBytes: MAX_FILE_BYTES,
                execution,
            });

            return {
                path,
                content,
            };
        } catch (error) {
            execution.throwIfAborted();

            return {
                path,
                error: stringifyUnknownError(error),
            };
        }
    };
    const readFunctions = paths.map((path) => () => readNote(path));
    const reads = await parallelsLimitPromise(readFunctions, PARALLEL_READS);
    const contents = new Map<RelativePath, string>();
    const errors: PathError[] = [];

    for (const read of reads) {
        if ('error' in read) {
            errors.push({
                path: read.path,
                message: read.error,
            });
        } else {
            contents.set(read.path, read.content);
        }
    }

    return {
        contents,
        errors,
    };
}
