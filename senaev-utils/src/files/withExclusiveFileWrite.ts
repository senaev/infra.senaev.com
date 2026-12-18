import type { CommandExecution } from '../commands/CommandExecution';
import { CommandError } from '../commands/CommandError';
import type { AbsolutePath } from '../types/Path/AbsolutePath';

// The paths written right now in this process, each with the execution of the command that holds
// it. Only in memory: other processes, e.g. Obsidian Sync or another replica, do not see it, so a
// write still checks that the file did not change.
const reserved = new Map<AbsolutePath, CommandExecution>();

/** Runs `run` as the only write to `path` in this process; see `withExclusiveFileWrites`. */
export async function withExclusiveFileWrite<T>({
    path, execution, run,
}: {
    path: AbsolutePath;
    execution: CommandExecution;
    run: () => Promise<T>;
}): Promise<T> {
    return await withExclusiveFileWrites({
        paths: [path],
        execution,
        run,
    });
}

/**
 * Runs `run` as the only write to `paths` in this process. When another command holds one of them,
 * it fails with `conflict` instead of waiting, so parallel writes neither deadlock nor both
 * check the old content and silently lose one of the changes.
 *
 * A path that the same execution already holds is used as it is, so a command can reserve all its
 * files first and then write each one with a helper that takes the lock itself.
 */
export async function withExclusiveFileWrites<T>({
    paths, execution, run,
}: {
    paths: readonly AbsolutePath[];
    execution: CommandExecution;
    run: () => Promise<T>;
}): Promise<T> {
    await execution.checkpoint();
    if (paths.some((path) => reserved.has(path) && reserved.get(path) !== execution)) {
        throw new CommandError('conflict', 'Another write of this file is in progress');
    }

    const added = paths.filter((path) => !reserved.has(path));

    added.forEach((path) => reserved.set(path, execution));
    try {
        return await run();
    } finally {
        added.forEach((path) => reserved.delete(path));
    }
}
