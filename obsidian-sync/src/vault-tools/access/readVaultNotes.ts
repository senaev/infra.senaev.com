import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';

import { readFrontmatters } from '../../vault-store/readFrontmatters';
import { readAliases } from '../markdown/frontmatter';
import type { VaultToolsConfig } from '../vaultToolsConfig';

import { type PathError, readNotes } from './readNotes';
import { isNotePath } from './vaultAccess';
import { walkVault } from './walkVault';

const MAX_REPORTED_ERRORS = 20;

export type VaultNotes = {
    /** Every visible file, notes and attachments, because links can point at both. */
    files: string[];
    contents: Map<string, string>;
    /** Without the notes that have no frontmatter. */
    aliasesByNote: Map<string, string[]>;
    scan: {
        scannedFiles: number;
        complete: boolean;
        readErrorCount: number;
        readErrors: PathError[];
    };
};

/** Reads every note of the vault. A note that cannot be read is reported, not thrown. */
export async function readVaultNotes(config: VaultToolsConfig, execution: CommandExecution): Promise<VaultNotes> {
    const files = await walkVault(config, '', execution);
    const notePaths = files.filter((file) => isNotePath(config, file));
    const { results: notes, errors: readErrors } = await readNotes({
        config,
        paths: notePaths,
        processNote: (path, content) => {
            return {
                path,
                content,
            };
        },
        execution,
    });
    const notesWithFrontmatter = await readFrontmatters({
        files: config.files,
        paths: notes.map(({ path }) => path),
        execution,
    });
    const contents = new Map(notes.map(({ path, content }) => [
        path,
        content,
    ]));
    const aliasesByNote = new Map(notesWithFrontmatter.map(({ path, frontmatter }) => [
        path,
        readAliases(frontmatter),
    ]));

    return {
        files,
        contents,
        aliasesByNote,
        scan: {
            scannedFiles: notePaths.length,
            complete: readErrors.length === 0,
            readErrorCount: readErrors.length,
            readErrors: readErrors.slice(0, MAX_REPORTED_ERRORS),
        },
    };
}
