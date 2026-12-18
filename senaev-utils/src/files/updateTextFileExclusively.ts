import type { CommandExecution } from '../commands/CommandExecution';
import { CommandError } from '../commands/CommandError';
import { replaceFileAtomically } from '../utils/fs/atomicFileWrite/atomicFileWrite';

import {
    assertWritableText, MAX_TEXT_FILE_BYTES, readTextFile,
} from './readTextFile';
import { withExclusiveFileWrite } from './withExclusiveFileWrite';

export type UpdatedTextFile = {
    before: string;
    after: string;
    changed: boolean;
};

/**
 * Changes a text file in one flow, as the only write to it in this process
 * (`withExclusiveFileWrite`):
 *
 * 1. reads the file and passes its content to `update`, which returns the desired content;
 * 2. reads the file again and fails with `conflict` when another process (Obsidian, Obsidian
 *    Sync) changed it while `update` ran;
 * 3. writes the new content atomically and reports `absolutePath` with `execution.changedPath`;
 * 4. reads the file back and fails with `conflict` when it does not hold exactly that content.
 *
 * Every read is `readTextFile`, so a file that is too large, binary or not valid UTF-8 fails, and
 * so does new content that would not read back as text. Nothing is written when `update` throws
 * or returns the same content.
 */
export async function updateTextFileExclusively({
    absolutePath, update, execution,
}: {
    absolutePath: string;
    update: (content: string) => string | Promise<string>;
    execution: CommandExecution;
}): Promise<UpdatedTextFile> {
    return await withExclusiveFileWrite(absolutePath, async () => {
        const before = await readTextFile(absolutePath, execution, MAX_TEXT_FILE_BYTES);
        const after = await update(before);
        const changed = after !== before;

        if (!changed) {
            return {
                before,
                after,
                changed,
            };
        }

        assertWritableText(after);

        const current = await readTextFile(absolutePath, execution, MAX_TEXT_FILE_BYTES);

        if (current !== before) {
            throw new CommandError('conflict', 'The file changed while the edit was prepared; nothing was written, read it again and retry');
        }

        // Recorded the moment the new content is in place, so the operation reports the change even
        // when the check below fails or the call is cancelled.
        await replaceFileAtomically({
            absolutePath,
            content: after,
            signal: execution.signal,
            published: () => execution.changedPath(absolutePath),
        });

        const written = await readTextFile(absolutePath, execution, MAX_TEXT_FILE_BYTES);

        if (written !== after) {
            throw new CommandError('conflict', 'The file was written, but another writer changed it right after; read it again before the next edit');
        }

        return {
            before,
            after,
            changed,
        };
    }, execution);
}
