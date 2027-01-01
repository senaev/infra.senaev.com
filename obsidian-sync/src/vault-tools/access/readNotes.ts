import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { MAX_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';
import type { PositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { parallelsLimitPromise } from 'senaev-utils/src/utils/parallelsLimitPromise';

import type { VaultToolsConfig } from '../vaultToolsConfig';

export type PathError = {
    path: RelativePath;
    message: string;
};

/** How many notes are read at once. */
const PARALLEL_READS = 32 as PositiveInteger;

/**
 * Reads many notes, for a scan of the vault, and runs `processNote` for each one as soon as it is
 * read. Only the results are kept, so the text of the whole vault is never in memory at once. Both
 * lists keep the order of `paths`. A note that cannot be read is reported in `errors`, not thrown.
 *
 * One read at a time took about 14 s on a vault of about 3,800 notes, longer than the 5 s that a
 * tool call waits before it answers with a running operation.
 */
export async function readNotes<T>({
    config,
    paths,
    processNote,
    execution,
}: {
    config: VaultToolsConfig;
    paths: readonly RelativePath[];
    processNote: (path: RelativePath, content: string) => Promise<T> | T;
    execution: CommandExecution;
}): Promise<{ results: T[]; errors: PathError[] }> {
    const readNote = async (path: RelativePath): Promise<{ result: T } | { error: PathError }> => {
        await execution.checkpoint();
        let content: string;

        try {
            content = await config.files.readText({
                path,
                maxBytes: MAX_FILE_BYTES,
                execution,
            });
        } catch (error) {
            execution.throwIfAborted();

            return {
                error: {
                    path,
                    message: stringifyUnknownError(error),
                },
            };
        }

        return { result: await processNote(path, content) };
    };
    const readFunctions = paths.map((path) => () => readNote(path));
    const reads = await parallelsLimitPromise(readFunctions, PARALLEL_READS);

    return {
        results: reads.flatMap((read) => 'result' in read ? [read.result] : []),
        errors: reads.flatMap((read) => 'error' in read ? [read.error] : []),
    };
}
