import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';

import { readTextIfExists } from '../../vault-store/readTextIfExists';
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

    return await readTextIfExists({
        files: config.files,
        path,
        execution,
    });
}
