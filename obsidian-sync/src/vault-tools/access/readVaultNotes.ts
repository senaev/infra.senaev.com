import { join } from 'node:path';

import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { readTextFile } from 'senaev-utils/src/files/readTextFile';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';

import { readAliases, splitNote } from '../markdown/frontmatter';
import type { VaultToolsConfig } from '../vaultToolsConfig';

import { isNotePath } from './vaultAccess';
import { type PathError, walkVault } from './walkVault';
import { MAX_FILE_BYTES } from './vaultFiles';

const MAX_REPORTED_ERRORS = 20;

export type VaultNotes = {
    /** Every visible file, notes and attachments, because links can point at both. */
    files: string[];
    contents: Map<string, string>;
    aliasesByNote: Map<string, string[]>;
    scan: {
        scannedFiles: number;
        complete: boolean;
        readErrorCount: number;
        readErrors: PathError[];
        walkErrors: PathError[];
    };
};

/** Reads every note of the vault. A note that cannot be read is reported, not thrown. */
export async function readVaultNotes(config: VaultToolsConfig, execution: CommandExecution): Promise<VaultNotes> {
    const walk = await walkVault(config, '', execution);
    const notePaths = walk.files.filter((file) => isNotePath(config, file));
    const contents = new Map<string, string>();
    const aliasesByNote = new Map<string, string[]>();
    const readErrors: PathError[] = [];

    for (const notePath of notePaths) {
        await execution.checkpoint();
        try {
            const absolutePath = join(config.root, notePath);

            const content = await readTextFile({
                path: absolutePath,
                execution,
                maxBytes: MAX_FILE_BYTES,
            });

            contents.set(notePath, content);
            const aliases = readAliases(splitNote(content).frontmatter);

            aliasesByNote.set(notePath, aliases);
        } catch (error) {
            execution.throwIfAborted();
            readErrors.push({
                path: notePath,
                message: stringifyUnknownError(error),
            });
        }
    }

    return {
        files: walk.files,
        contents,
        aliasesByNote,
        scan: {
            scannedFiles: notePaths.length,
            complete: walk.errors.length === 0 && readErrors.length === 0,
            readErrorCount: readErrors.length,
            readErrors: readErrors.slice(0, MAX_REPORTED_ERRORS),
            walkErrors: walk.errors.slice(0, MAX_REPORTED_ERRORS),
        },
    };
}
