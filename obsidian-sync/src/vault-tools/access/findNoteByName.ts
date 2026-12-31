import { CommandError } from 'senaev-utils/src/commands/CommandError';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { noteName } from 'senaev-utils/src/obsidianDailyNotes/dailyReminders';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';

import type { VaultToolsConfig } from '../vaultToolsConfig';

import { isNotePath } from './vaultAccess';
import { walkVault } from './walkVault';

/**
 * The path of the note called `name`, without `.md`, in any folder, so the owner can move a note that
 * the code uses. Fails with `not_found` when there is no such note, and with `ambiguous` when there
 * are several.
 */
export async function findNoteByName({
    config, name, execution,
}: {
    config: VaultToolsConfig;
    name: string;
    execution: CommandExecution;
}): Promise<RelativePath> {
    // Folders that cannot be read are ignored: the sync can remove one during the walk.
    const { files } = await walkVault(config, '', execution);
    const [
        path,
        ...others
    ] = files.filter((file) => isNotePath(config, file) && noteName(file) === name);

    if (path === undefined) {
        throw new CommandError('not_found', `There is no note called "${name}" in the vault`);
    }

    if (others.length > 0) {
        throw new CommandError('ambiguous', `The vault has ${others.length + 1} notes called "${name}"`);
    }

    return path;
}
