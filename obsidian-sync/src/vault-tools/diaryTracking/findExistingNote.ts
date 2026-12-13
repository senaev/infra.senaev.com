import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { CommandError } from 'senaev-utils/src/commands/CommandError';

import { resolveExistingNote } from '../access/vaultAccess';
import type { VaultToolsConfig } from '../vaultToolsConfig';

/** The absolute path of an existing note, or `undefined` when there is none. */
export async function findExistingNote(config: VaultToolsConfig, path: string, execution: CommandExecution): Promise<string | undefined> {
    try {
        return await resolveExistingNote(config, path, execution);
    } catch (error) {
        execution.throwIfAborted();
        if (error instanceof CommandError && error.code === 'not_found') {
            return undefined;
        }

        throw error;
    }
}
