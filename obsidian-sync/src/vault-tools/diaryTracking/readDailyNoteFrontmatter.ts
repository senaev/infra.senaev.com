import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { isCommandErrorWithCode } from 'senaev-utils/src/commands/isCommandErrorWithCode';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';

import type { NoteFrontmatter } from '../../vault-store/VaultMemory';
import { assertNotePath } from '../access/vaultAccess';
import type { VaultToolsConfig } from '../vaultToolsConfig';

/** `null` for a daily note without frontmatter, `undefined` when there is no such note. */
export async function readDailyNoteFrontmatter({
    config, path, execution,
}: {
    config: VaultToolsConfig;
    path: RelativePath;
    execution: CommandExecution;
}): Promise<NoteFrontmatter | undefined> {
    assertNotePath(config, path);

    try {
        return await config.files.readFrontmatter({
            path,
            execution,
        });
    } catch (error) {
        execution.throwIfAborted();
        if (isCommandErrorWithCode(error, 'not_found')) {
            return undefined;
        }

        throw error;
    }
}
