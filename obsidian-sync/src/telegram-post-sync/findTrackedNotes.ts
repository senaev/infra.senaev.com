import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';

import { readFrontmatters } from '../vault-store/readFrontmatters';
import type { VaultFileManager } from '../vault-store/VaultFileManager';

import { collectVaultMarkdownFiles } from './collectVaultMarkdownFiles';
import { TRACKING_KEY } from './readNoteTracking';

/** The paths of all notes with the tracking key. */
export async function findTrackedNotes(files: Pick<VaultFileManager, 'list' | 'readFrontmatter'>): Promise<RelativePath[]> {
    const markdownFiles = await collectVaultMarkdownFiles(files);
    const notes = await readFrontmatters({
        files,
        paths: markdownFiles.map(({ path }) => path),
        execution: createCommandExecution(),
    });

    return notes
        .filter(({ frontmatter }) => TRACKING_KEY in frontmatter)
        .map(({ path }) => path);
}
