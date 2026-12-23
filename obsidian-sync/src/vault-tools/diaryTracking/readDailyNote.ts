import { CommandError } from 'senaev-utils/src/commands/CommandError';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { MAX_EDITABLE_TEXT_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';

import { assertNotePath } from '../access/vaultAccess';
import type { VaultToolsConfig } from '../vaultToolsConfig';

/** The text of a daily note, or `undefined` when there is no such note. */
export async function readDailyNote({
    config, path, execution,
}: {
    config: VaultToolsConfig;
    path: RelativePath;
    execution: CommandExecution;
}): Promise<string | undefined> {
    assertNotePath(config, path);

    try {
        return await config.files.readText({
            path,
            maxBytes: MAX_EDITABLE_TEXT_FILE_BYTES,
            execution,
        });
    } catch (error) {
        execution.throwIfAborted();
        if (error instanceof CommandError && error.code === 'not_found') {
            return undefined;
        }

        throw error;
    }
}
