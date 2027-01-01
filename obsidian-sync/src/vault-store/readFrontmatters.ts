import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import type { PositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';
import { parallelsLimitPromise } from 'senaev-utils/src/utils/parallelsLimitPromise';

import { logger } from '../logger';

import type { VaultFileManager } from './VaultFileManager';

/** Only the notes that are not in memory yet need the disk. */
const PARALLEL_READS = 32 as PositiveInteger;

export type NoteWithFrontmatter = {
    path: RelativePath;
    frontmatter: Readonly<JsonObject>;
};

/** The notes of `paths` that have frontmatter, in the same order. A note that cannot be read is logged and left out. */
export async function readFrontmatters({
    files, paths, execution,
}: {
    files: Pick<VaultFileManager, 'readFrontmatter'>;
    paths: readonly RelativePath[];
    execution: CommandExecution;
}): Promise<NoteWithFrontmatter[]> {
    const readFunctions = paths.map((path) => async (): Promise<NoteWithFrontmatter | null> => {
        try {
            const frontmatter = await files.readFrontmatter({
                path,
                execution,
            });

            return frontmatter && {
                path,
                frontmatter,
            };
        } catch {
            execution.throwIfAborted();
            // Without the error: the message of the YAML parser quotes the note.
            logger.warn({ path }, '⚠️ Could not read the frontmatter of a note');

            return null;
        }
    });
    const notes = await parallelsLimitPromise(readFunctions, PARALLEL_READS);

    return notes.filter((note) => note !== null);
}
