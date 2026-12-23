import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { assertExpectedHash } from 'senaev-utils/src/files/contentHash';
import { assertWritableText, MAX_EDITABLE_TEXT_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';

import type { VaultToolsConfig } from '../vaultToolsConfig';

/**
 * Changes the version of a text file that the caller has read. Fails with `conflict` when the file
 * has another version, also when it changes while `edit` runs. Nothing is written when `edit` throws
 * or returns the same text.
 */
export async function editTextFile({
    config, path, expectedHash, edit, execution,
}: {
    config: VaultToolsConfig;
    path: RelativePath;
    expectedHash: string;
    edit: (content: string) => string | Promise<string>;
    execution: CommandExecution;
}): Promise<{ before: string; after: string }> {
    const before = await config.files.readText({
        path,
        maxBytes: MAX_EDITABLE_TEXT_FILE_BYTES,
        execution,
    });

    assertExpectedHash(before, expectedHash, 'note');

    const after = await edit(before);

    if (after !== before) {
        assertWritableText(after);
        await config.files.write({
            writes: [
                {
                    operation: 'replace',
                    path,
                    content: Buffer.from(after),
                    expectedHash,
                },
            ],
            execution,
        });
    }

    return {
        before,
        after,
    };
}
