import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { MAX_EDITABLE_TEXT_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';

import { createOrReplaceFile } from '../vault-store/createOrReplaceFile';
import type { VaultFileManager } from '../vault-store/VaultFileManager';

export type FrontmatterRewrite = (input: {
    lines: string[];
    /** Index of the closing `---`, so a rewrite knows where the frontmatter block ends. */
    closingIndex: number;
}) => string[];

/**
 * Re-reads a note, hands its lines to `rewrite`, and replaces the note with the result.
 *
 * Every write to a note the user authored goes through here, so all of them inherit the same
 * guarantees: the file is read immediately before the change instead of reusing a copy from
 * earlier, and the frontmatter block is proven to exist first. The write fails with `conflict`
 * when the note changes meanwhile, so that change is kept.
 *
 * `rewrite` is expected to throw when it cannot justify a change, which aborts the write and
 * leaves the note untouched.
 *
 * Use this sparingly. The write replaces the file through a rename, which detaches the inotify
 * watch from this path for good, leaving reconcileTrackedNotes as the only thing that still
 * notices the edits that `ob sync` makes to this note.
 *
 * Today the only caller is the post-link write-back, which runs once per note.
 */
export async function updateNoteFrontmatter({
    files, relativePath, rewrite,
}: {
    files: Pick<VaultFileManager, 'readText' | 'write'>;
    relativePath: string;
    rewrite: FrontmatterRewrite;
}): Promise<void> {
    const execution = createCommandExecution();
    const existingText = await files.readText({
        path: relativePath,
        maxBytes: MAX_EDITABLE_TEXT_FILE_BYTES,
        execution,
    });
    const lines = existingText.split('\n');

    if (lines[0]?.trim() !== '---') {
        throw new Error(`Note "${relativePath}" has no frontmatter to update`);
    }

    const closingIndex = lines.findIndex((line, index) => index > 0 && line.trim() === '---');

    if (closingIndex === -1) {
        throw new Error(`Note "${relativePath}" has an unterminated frontmatter block`);
    }

    const updated = rewrite({
        lines,
        closingIndex,
    });
    const write = createOrReplaceFile({
        path: relativePath,
        existingText,
        newText: updated.join('\n'),
    });

    await files.write({
        writes: [write],
        execution,
    });
}
