import type { CommandExecution } from '../commands/CommandExecution';
import { CommandError } from '../commands/CommandError';
import type { AbsolutePath } from '../types/Path/AbsolutePath';

// The paths written right now in this process. Only in memory: other processes, e.g. Obsidian
// Sync or another replica, do not see it, so a write still checks that the file did not change.
const reserved = new Set<AbsolutePath>();

/** Runs `run` as the only write to `path` in this process; see `withExclusiveFileWrites`. */
export async function withExclusiveFileWrite<T>(path: AbsolutePath, run: () => Promise<T>, execution: CommandExecution): Promise<T> {
    return await withExclusiveFileWrites([path], run, execution);
}

/**
 * Runs `run` as the only write to `paths` in this process. When another write holds one of them,
 * it fails with `conflict` instead of waiting, so parallel writes neither deadlock nor both
 * check the old content and silently lose one of the changes.
 */
export async function withExclusiveFileWrites<T>(paths: readonly AbsolutePath[], run: () => Promise<T>, execution: CommandExecution): Promise<T> {
    await execution.checkpoint();
    if (paths.some((path) => reserved.has(path))) {
        throw new CommandError('conflict', 'Another write of this file is in progress');
    }

    paths.forEach((path) => reserved.add(path));
    try {
        return await run();
    } finally {
        paths.forEach((path) => reserved.delete(path));
    }
}
