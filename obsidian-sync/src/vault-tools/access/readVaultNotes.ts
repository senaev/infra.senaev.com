import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';

import { readAliases, splitNote } from '../markdown/frontmatter';
import type { VaultToolsConfig } from '../vaultToolsConfig';

import { readNotes } from './readNotes';
import { isNotePath } from './vaultAccess';
import { type PathError, walkVault } from './walkVault';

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
    const { results: notes, errors: readErrors } = await readNotes({
        config,
        paths: notePaths,
        processNote: (path, content) => {
            return {
                path,
                content,
                aliases: readAliases(splitNote(content).frontmatter),
            };
        },
        execution,
    });
    const contents = new Map<string, string>();
    const aliasesByNote = new Map<string, string[]>();

    for (const {
        path, content, aliases,
    } of notes) {
        contents.set(path, content);
        aliasesByNote.set(path, aliases);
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
