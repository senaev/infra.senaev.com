import type { CommandExecution } from '../commands/CommandExecution';
import { CommandError } from '../commands/CommandError';
import { replaceFileAtomically } from '../utils/fs/atomicFileWrite/atomicFileWrite';

export type UpdatedTextFile = {
    before: string;
    after: string;
    changed: boolean;
};

/**
 * Changes a text file in one flow: reads it, passes its content to `update`, writes the content
 * that `update` returns atomically, and reads the file again to check that it holds exactly that
 * content. Nothing is written when `update` throws or returns the same content.
 *
 * `read` is the reader of the caller, so its own checks (size, encoding, binary files) apply to
 * both reads. Call it inside `withExclusiveFileWrite` of the same file: that keeps other writes
 * of this process away, and the check after the write catches a writer of another process
 * (Obsidian, Obsidian Sync) that replaced the file meanwhile.
 */
export async function updateTextFile({
    absolutePath, read, update, published, execution,
}: {
    absolutePath: string;
    read: (absolutePath: string) => Promise<string>;
    update: (content: string) => string | Promise<string>;
    /** Called once the new content is in place, as in `replaceFileAtomically`. */
    published: () => void;
    execution: CommandExecution;
}): Promise<UpdatedTextFile> {
    const before = await read(absolutePath);
    const after = await update(before);
    const changed = after !== before;

    if (!changed) {
        return {
            before,
            after,
            changed,
        };
    }

    await execution.checkpoint();
    await replaceFileAtomically(absolutePath, after, execution.signal, published);

    const written = await read(absolutePath);

    if (written !== after) {
        throw new CommandError('conflict', 'The file was written, but another writer changed it right after; read it again before the next edit');
    }

    return {
        before,
        after,
        changed,
    };
}
