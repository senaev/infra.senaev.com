import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { isSyncedFile } from 'senaev-utils/src/obsidianSync/syncedPaths';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';

import type { VaultFileManager } from './VaultFileManager';

/** False for a note in the trash. */
export function isSyncedNote(path: RelativePath): boolean {
    return path.endsWith('.md') && isSyncedFile(path);
}

/** The sorted paths of all notes of the vault. */
export async function listSyncedNotes(
    files: Pick<VaultFileManager, 'list'>,
    execution: CommandExecution
): Promise<RelativePath[]> {
    const { files: notes } = await files.list({
        folder: '',
        filters: { includeFile: isSyncedNote },
        execution,
    });

    return notes.map(({ path }) => path).sort();
}
