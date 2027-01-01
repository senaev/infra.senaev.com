import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';

import { listSyncedNotes } from '../vault-store/listSyncedNotes';
import { readFrontmatters } from '../vault-store/readFrontmatters';
import type { VaultFileManager } from '../vault-store/VaultFileManager';

import { TRACKING_KEY } from './readNoteTracking';

/** The paths of all notes with the tracking key. */
export async function findTrackedNotes(files: Pick<VaultFileManager, 'list' | 'readFrontmatter'>): Promise<RelativePath[]> {
    const execution = createCommandExecution();
    const paths = await listSyncedNotes(files, execution);
    const notes = await readFrontmatters({
        files,
        paths,
        execution,
    });

    return notes
        .filter(({ frontmatter }) => TRACKING_KEY in frontmatter)
        .map(({ path }) => path);
}
