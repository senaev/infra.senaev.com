import { basename } from 'node:path';

import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { MAX_EDITABLE_TEXT_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';

import { logger } from '../logger';
import { parseNoteFrontmatter } from '../markdown/parseNoteFrontmatter';
import { collectVaultMarkdownFiles } from '../telegram-post-sync/collectVaultMarkdownFiles';
import type { VaultFileManager } from '../vault-store/VaultFileManager';

import type { VaultNote } from './collectMilestones';

async function readVaultNote(
    files: Pick<VaultFileManager, 'readText'>,
    path: RelativePath
): Promise<VaultNote | null> {
    let content: string;

    try {
        content = await files.readText({
            path,
            maxBytes: MAX_EDITABLE_TEXT_FILE_BYTES,
            execution: createCommandExecution(),
        });
    } catch (error) {
        // A note can vanish between the walk and the read while sync is running.
        logger.warn({
            err: error,
            path,
        }, '⚠️ Could not read note');

        return null;
    }

    let frontmatter: JsonObject | null;

    try {
        frontmatter = parseNoteFrontmatter(content);
    } catch (error) {
        logger.warn({
            err: error,
            path,
        }, '⚠️ Could not parse note frontmatter');

        return null;
    }

    if (frontmatter === null) {
        return null;
    }

    return {
        path,
        basename: basename(path, '.md'),
        frontmatter,
    };
}

/** Every vault note that has frontmatter, sorted by path so the output order is stable. */
export async function readVaultNotes(files: Pick<VaultFileManager, 'listWithStats' | 'readText'>): Promise<VaultNote[]> {
    const markdownFiles = await collectVaultMarkdownFiles(files);
    const paths = markdownFiles.map(({ path }) => path).sort();
    const notes: VaultNote[] = [];

    // Sequential on purpose: thousands of parallel reads can run out of file descriptors.
    for (const path of paths) {
        const note = await readVaultNote(files, path);

        if (note) {
            notes.push(note);
        }
    }

    return notes;
}
