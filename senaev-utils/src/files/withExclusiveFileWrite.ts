import type { CommandExecution } from '../commands/CommandExecution';
import { CommandError } from '../commands/CommandError';
import type { AbsolutePath } from '../types/Path/AbsolutePath';

// The locks are only in memory: another program that writes the same files does not see them.

/** The paths written right now, each with the execution of the command that holds it. */
const writes = new Map<AbsolutePath, { execution: CommandExecution; finished: Promise<void> }>();
/** The ends of the reads that run right now. */
const reads = new Map<AbsolutePath, Set<Promise<void>>>();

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
 * Runs `run` as the only write to `paths` in this process. When another command writes one of them,
 * it fails with `conflict` instead of waiting, so parallel writes neither deadlock nor both
 * check the old content and silently lose one of the changes. It waits for the reads that already
 * run with `withSharedFileRead`, and new ones wait for it.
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
    if (paths.some((path) => writes.has(path) && writes.get(path)?.execution !== execution)) {
        throw new CommandError('conflict', 'Another write of this file is in progress');
    }

    const added = paths.filter((path) => !writes.has(path));
    const { promise: finished, resolve: finish } = Promise.withResolvers<void>();

    added.forEach((path) => writes.set(path, {
        execution,
        finished,
    }));
    try {
        const runningReads = added.flatMap((path) => [...reads.get(path) ?? []]);

        await Promise.all(runningReads);

        return await run();
    } finally {
        added.forEach((path) => writes.delete(path));
        finish();
    }
}

/**
 * Runs `run` while no other command writes `path` in this process; other reads can run together
 * with it. Waits for a write that already runs, except for a write by the same execution.
 *
 * Two rules against waiting forever: `run` does not write the same file, and only one command at a
 * time reads other files while it holds its own writes (now it is the check of the vault's disk).
 */
export async function withSharedFileRead<T>({
    path, execution, run,
}: {
    path: AbsolutePath;
    execution: CommandExecution;
    run: () => Promise<T>;
}): Promise<T> {
    let write = writes.get(path);

    while (write !== undefined && write.execution !== execution) {
        await write.finished;
        write = writes.get(path);
    }

    const runningReads = reads.get(path) ?? new Set();
    const { promise: finished, resolve: finish } = Promise.withResolvers<void>();

    runningReads.add(finished);
    reads.set(path, runningReads);
    try {
        return await run();
    } finally {
        runningReads.delete(finished);
        if (runningReads.size === 0) {
            reads.delete(path);
        }

        finish();
    }
}
