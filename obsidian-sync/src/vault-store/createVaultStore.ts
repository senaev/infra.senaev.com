import {
    link, stat, unlink,
} from 'node:fs/promises';
import { join } from 'node:path';

import { CommandError } from 'senaev-utils/src/commands/CommandError';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { assertNoSymlinkOnPath, prepareNewFilePath } from 'senaev-utils/src/files/rootRelativePath';
import { withExclusiveFileWrites } from 'senaev-utils/src/files/withExclusiveFileWrite';
import type { Bytes } from 'senaev-utils/src/types/Bytes/Bytes';
import type { AbsolutePath } from 'senaev-utils/src/types/Path/AbsolutePath';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';
import type { Milliseconds } from 'senaev-utils/src/types/Time/Milliseconds';
import type { Seconds } from 'senaev-utils/src/types/Time/Seconds';
import { isAlreadyExistsError } from 'senaev-utils/src/utils/Error/isAlreadyExistsError/isAlreadyExistsError';
import { isNotFoundError } from 'senaev-utils/src/utils/Error/isNotFoundError/isNotFoundError';
import { createFileIfNotExists, replaceFileAtomically } from 'senaev-utils/src/utils/fs/atomicFileWrite/atomicFileWrite';
import {
    walkDirectory, type WalkDirectoryFilters, type WalkDirectoryResult,
} from 'senaev-utils/src/utils/fs/walkDirectory/walkDirectory';

import { logger } from '../logger';
import {
    assertByteHash, hashBytes, readFileBytes,
} from '../vault-tools/access/vaultFiles';

import {
    createVaultStoreMetrics, type VaultSource, type VaultWriteOperation,
} from './vaultStoreMetrics';

export type VaultChange = {
    path: RelativePath;
    operation: VaultWriteOperation;
    source: VaultSource;
};

type FileTarget = {
    path: RelativePath;
    execution: CommandExecution;
};

/**
 * Reads and writes the vault for one feature of the service, for example the MCP tools or the
 * reminders. All features see the same files; the feature's name is only used in metrics and change
 * events. Every path is relative to the vault.
 */
export type VaultFiles = {
    /** Fails with `not_found` when there is no such file. */
    read: (options: FileTarget & { maxBytes: Bytes }) => Promise<Buffer>;
    /** Creates the file and its folders. Fails with `already_exists` when something is at the path. */
    create: (options: FileTarget & { content: Uint8Array }) => Promise<void>;
    /** Fails with `conflict` when the file no longer has `expectedHash`. */
    replace: (options: FileTarget & { content: Uint8Array; expectedHash: string }) => Promise<void>;
    /** Fails with `conflict` when the file no longer has `expectedHash`. */
    remove: (options: FileTarget & { expectedHash: string }) => Promise<void>;
    /**
     * Fails with `conflict` when the file no longer has `expectedHash`, and with `already_exists`
     * when something is at `newPath`. Listeners get a `create` of the new path, then a `remove` of
     * the old one.
     */
    move: (options: FileTarget & { newPath: RelativePath; expectedHash: string }) => Promise<void>;
    /** Fails with `not_found` when there is no such folder. */
    list: (options: {
        folder: RelativePath;
        filters: WalkDirectoryFilters;
        execution: CommandExecution;
    }) => Promise<WalkDirectoryResult>;
    /**
     * Reserves several files for one command: another command that writes one of them fails with
     * `conflict`. The writes inside `run` must use the same `execution`.
     */
    withExclusiveWrites: <T>(options: {
        paths: readonly RelativePath[];
        execution: CommandExecution;
        run: () => Promise<T>;
    }) => Promise<T>;
};

function secondsSince(startedAt: Milliseconds): Seconds {
    return (performance.now() - startedAt) / 1000;
}

/**
 * The only code that reads and writes the files of the vault. It does not decide which files a
 * caller may see: that stays with the caller.
 */
export function createVaultStore(root: AbsolutePath) {
    const metrics = createVaultStoreMetrics();
    const listeners = new Set<(change: VaultChange) => void>();

    function notify(change: VaultChange): void {
        for (const listener of listeners) {
            try {
                listener(change);
            } catch (error) {
                // The file is already written, so a broken listener must not fail the write.
                logger.error({ err: error }, '❌ A listener of vault changes failed');
            }
        }
    }

    async function readFromDisk({
        path, execution, maxBytes,
    }: FileTarget & { maxBytes: Bytes }): Promise<{ absolutePath: AbsolutePath; bytes: Buffer }> {
        try {
            const absolutePath = await assertNoSymlinkOnPath({
                root,
                relativePath: path,
                execution,
            });
            const stats = await stat(absolutePath);

            if (!stats.isFile()) {
                throw new CommandError('not_found', 'Path is not a regular file');
            }

            return {
                absolutePath,
                bytes: await readFileBytes(absolutePath, execution, maxBytes),
            };
        } catch (error) {
            execution.throwIfAborted();
            if (isNotFoundError(error)) {
                throw new CommandError('not_found', 'File does not exist');
            }

            throw error;
        }
    }

    /** `walkDirectory` skips the symbolic links it finds, but follows one in the path of its start folder. */
    async function assertFolder({ path, execution }: FileTarget): Promise<void> {
        try {
            const absolutePath = await assertNoSymlinkOnPath({
                root,
                relativePath: path,
                execution,
            });
            const stats = await stat(absolutePath);

            if (!stats.isDirectory()) {
                throw new CommandError('not_found', 'Path is not a folder');
            }
        } catch (error) {
            execution.throwIfAborted();
            if (isNotFoundError(error)) {
                throw new CommandError('not_found', 'Folder does not exist');
            }

            throw error;
        }
    }

    function forSource(source: VaultSource): VaultFiles {
        const withExclusiveWrites: VaultFiles['withExclusiveWrites'] = ({
            paths, execution, run,
        }) => withExclusiveFileWrites({
            paths: paths.map((path) => join(root, path)),
            execution,
            run,
        });

        function reportWrite({
            path, execution, operation, bytes, startedAt,
        }: FileTarget & { operation: VaultWriteOperation; bytes: Bytes; startedAt: Milliseconds }): void {
            const seconds = secondsSince(startedAt);

            metrics.recordWrite({
                source,
                operation,
                bytes,
                seconds,
            });
            execution.updateChangedFilesList(path);
            notify({
                path,
                operation,
                source,
            });
        }

        async function readExpectedVersion({
            path, execution, expectedHash,
        }: FileTarget & { expectedHash: string }): Promise<AbsolutePath> {
            const { absolutePath, bytes } = await readFromDisk({
                path,
                execution,
                maxBytes: Infinity,
            });

            try {
                assertByteHash(bytes, expectedHash);
            } catch (error) {
                metrics.recordConflict(source);
                throw error;
            }

            return absolutePath;
        }

        /** Runs `publish`, which must fail with `EEXIST` instead of overwriting, for a new file. */
        async function publishNewFile({
            path, execution, publish,
        }: FileTarget & { publish: (absolutePath: AbsolutePath) => Promise<void> }): Promise<void> {
            const absolutePath = await prepareNewFilePath({
                root,
                relativePath: path,
                execution,
            });

            try {
                await publish(absolutePath);
            } catch (error) {
                execution.throwIfAborted();
                if (isAlreadyExistsError(error)) {
                    throw new CommandError('already_exists', `"${path}" already exists`);
                }

                throw error;
            }
        }

        return {
            withExclusiveWrites,
            read: async (options) => {
                const startedAt = performance.now();
                const { bytes } = await readFromDisk(options);
                const seconds = secondsSince(startedAt);

                metrics.recordRead({
                    source,
                    bytes: bytes.byteLength,
                    seconds,
                });

                return bytes;
            },
            create: ({
                path, content, execution,
            }) => withExclusiveWrites({
                paths: [path],
                execution,
                run: async () => {
                    const startedAt = performance.now();

                    await publishNewFile({
                        path,
                        execution,
                        publish: (absolutePath) => createFileIfNotExists({
                            absolutePath,
                            content,
                            signal: execution.signal,
                        }),
                    });
                    reportWrite({
                        path,
                        execution,
                        operation: 'create',
                        bytes: content.byteLength,
                        startedAt,
                    });
                },
            }),
            replace: ({
                path, content, expectedHash, execution,
            }) => withExclusiveWrites({
                paths: [path],
                execution,
                run: async () => {
                    const startedAt = performance.now();
                    const absolutePath = await readExpectedVersion({
                        path,
                        execution,
                        expectedHash,
                    });

                    if (hashBytes(content) === expectedHash) {
                        metrics.recordUnchangedWrite(source);

                        return;
                    }

                    await replaceFileAtomically({
                        absolutePath,
                        content,
                        signal: execution.signal,
                    });
                    reportWrite({
                        path,
                        execution,
                        operation: 'replace',
                        bytes: content.byteLength,
                        startedAt,
                    });
                },
            }),
            remove: ({
                path, expectedHash, execution,
            }) => withExclusiveWrites({
                paths: [path],
                execution,
                run: async () => {
                    const startedAt = performance.now();
                    const absolutePath = await readExpectedVersion({
                        path,
                        execution,
                        expectedHash,
                    });

                    execution.throwIfAborted();
                    await unlink(absolutePath);
                    reportWrite({
                        path,
                        execution,
                        operation: 'remove',
                        bytes: 0,
                        startedAt,
                    });
                },
            }),
            move: ({
                path, newPath, expectedHash, execution,
            }) => withExclusiveWrites({
                paths: [
                    path,
                    newPath,
                ],
                execution,
                run: async () => {
                    const createStartedAt = performance.now();
                    const oldAbsolutePath = await readExpectedVersion({
                        path,
                        execution,
                        expectedHash,
                    });

                    // `link` fails when the new path is taken, while `rename` would overwrite it.
                    await publishNewFile({
                        path: newPath,
                        execution,
                        publish: (newAbsolutePath) => link(oldAbsolutePath, newAbsolutePath),
                    });
                    reportWrite({
                        path: newPath,
                        execution,
                        operation: 'create',
                        bytes: 0,
                        startedAt: createStartedAt,
                    });

                    const removeStartedAt = performance.now();

                    await unlink(oldAbsolutePath);
                    reportWrite({
                        path,
                        execution,
                        operation: 'remove',
                        bytes: 0,
                        startedAt: removeStartedAt,
                    });
                },
            }),
            list: async ({
                folder, filters, execution,
            }) => {
                await assertFolder({
                    path: folder,
                    execution,
                });

                return walkDirectory(root, folder, filters, execution);
            },
        };
    }

    return {
        forSource,
        /** Calls `listener` after each write of the store, and returns the function that stops it. */
        onChange: (listener: (change: VaultChange) => void): () => void => {
            listeners.add(listener);

            return () => {
                listeners.delete(listener);
            };
        },
        renderMetrics: metrics.render,
    };
}

export type VaultStore = ReturnType<typeof createVaultStore>;
