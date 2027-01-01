import type { Stats } from 'node:fs';
import {
    link, lstat, mkdir, readdir, rmdir, stat, unlink,
} from 'node:fs/promises';
import { join } from 'node:path';

import { CommandError, invalidArguments } from 'senaev-utils/src/commands/CommandError';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { decodeTextFile, MAX_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';
import {
    assertNoSymlinkOnPath, normalizeRootRelativePath, prepareNewFilePath,
} from 'senaev-utils/src/files/rootRelativePath';
import { withExclusiveFileWrites, withSharedFileRead } from 'senaev-utils/src/files/withExclusiveFileWrite';
import type { SyncFile } from 'senaev-utils/src/obsidianSync/SyncApi';
import { isSyncedFile } from 'senaev-utils/src/obsidianSync/syncedPaths';
import type { Bytes } from 'senaev-utils/src/types/Bytes/Bytes';
import type { AbsolutePath } from 'senaev-utils/src/types/Path/AbsolutePath';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';
import type { Milliseconds } from 'senaev-utils/src/types/Time/Milliseconds';
import type { Sha256Hash } from 'senaev-utils/src/utils/crypto/sha256/Sha256Hash';
import { isAlreadyExistsError } from 'senaev-utils/src/utils/Error/isAlreadyExistsError/isAlreadyExistsError';
import { isNotFoundError } from 'senaev-utils/src/utils/Error/isNotFoundError/isNotFoundError';
import { createFileIfNotExists, replaceFileAtomically } from 'senaev-utils/src/utils/fs/atomicFileWrite/atomicFileWrite';
import {
    walkDirectory, type WalkDirectoryError, type WalkDirectoryFilters,
} from 'senaev-utils/src/utils/fs/walkDirectory/walkDirectory';
import { millisecondsSince } from 'senaev-utils/src/utils/timers/millisecondsSince/millisecondsSince';

import {
    saveDeletionToIndex, saveFolderDeletionToIndex, saveNewFolderToIndex, saveWrittenFileToIndex,
} from '../sync-server/saveWriteToIndex';
import type { ServerIndex } from '../sync-server/ServerIndex';
import {
    assertByteHash, hashBytes, readFileBytes,
} from '../vault-tools/access/vaultFiles';

import { type FilePart, readFilePart } from './readFilePart';
import type {
    VaultFileList, VaultFileStats, VaultFolderEntry, VaultListedFile,
} from './VaultFileTree';
import {
    type NoteFrontmatter, type NoteLinks, parseFrontmatterBytes, parseLinksBytes, type VaultMemory,
} from './VaultMemory';
import type {
    VaultSource, VaultStoreMetrics, VaultWriteOperation,
} from './vaultStoreMetrics';

type VaultDiskFile = VaultListedFile & {
    createdAt: Date;
};

export type VaultChange = {
    path: RelativePath;
    operation: VaultWriteOperation;
    source: VaultSource;
};

type FileTarget = {
    path: RelativePath;
    execution: CommandExecution;
};

/** The times that a file has on the device that sent it. */
export type VaultDeviceTimes = Pick<SyncFile, 'createdAt' | 'modifiedAt'>;

type FileContent = {
    content: Uint8Array;
    /** `null` when the service itself writes the file now. */
    deviceTimes: VaultDeviceTimes | null;
};

/** `expectedHash` is the hash of the version that the write is based on. */
export type VaultWrite =
    /** Creates the file and its folders. */
    | { operation: 'create'; path: RelativePath; content: Uint8Array }
    | { operation: 'replace'; path: RelativePath; content: Uint8Array; expectedHash: string }
    | { operation: 'remove'; path: RelativePath; expectedHash: string }
    /** Listeners get a `create` of the new path, then a `remove` of the old one. */
    | { operation: 'move'; path: RelativePath; newPath: RelativePath; expectedHash: string };

/**
 * Refuses a path outside the vault, and another spelling of a path, e.g. `./note.md` or `a//b.md`:
 * two spellings of one file would look like two files.
 */
function assertPlainPath(path: RelativePath): void {
    const normalized = normalizeRootRelativePath(path);

    if (normalized !== path) {
        throw invalidArguments(`"${path}" must be written as "${normalized}"`);
    }
}

function getModificationDate(deviceTimes: VaultDeviceTimes | null): Date | undefined {
    if (deviceTimes === null) {
        return undefined;
    }

    return new Date(deviceTimes.modifiedAt);
}

function pathsOf(write: VaultWrite): RelativePath[] {
    if (write.operation === 'move') {
        return [
            write.path,
            write.newPath,
        ];
    }

    return [write.path];
}

function newPathOf(write: VaultWrite): RelativePath | null {
    if (write.operation === 'create') {
        return write.path;
    }

    if (write.operation === 'move') {
        return write.newPath;
    }

    return null;
}

/**
 * Reads and writes the vault for one feature of the service, for example the MCP tools or the
 * reminders. All features see the same files; the feature's name is only used in metrics, logs and
 * change events. Every path is relative to the vault.
 *
 * Created by `VaultStore`, which owns everything that the features share. A manager keeps no state
 * of its own, so two features never see different contents of one file.
 */
export class VaultFileManager {
    private readonly root: AbsolutePath;
    private readonly source: VaultSource;
    private readonly index: ServerIndex;
    private readonly memory: VaultMemory;
    private readonly metrics: VaultStoreMetrics;
    private readonly notifyChange: (change: VaultChange) => void;
    private readonly notifyDiskDifference: VoidFunction;

    public constructor({
        root, source, index, memory, metrics, notifyChange, notifyDiskDifference,
    }: {
        root: AbsolutePath;
        source: VaultSource;
        index: ServerIndex;
        memory: VaultMemory;
        metrics: VaultStoreMetrics;
        notifyChange: (change: VaultChange) => void;
        notifyDiskDifference: VoidFunction;
    }) {
        this.root = root;
        this.source = source;
        this.index = index;
        this.memory = memory;
        this.metrics = metrics;
        this.notifyChange = notifyChange;
        this.notifyDiskDifference = notifyDiskDifference;
    }

    /**
     * Fails with `not_found` when there is no such file. The bytes come from the memory when it has
     * them, and other readers get the same buffer, so the caller must not change it.
     */
    public async read(options: FileTarget & { maxBytes: Bytes }): Promise<Buffer> {
        const {
            path, execution, maxBytes,
        } = options;

        assertPlainPath(path);
        const remembered = this.memory.getContent(path);

        if (remembered === undefined) {
            return this.readAndRemember(options);
        }

        await execution.checkpoint();

        if (remembered.byteLength > maxBytes) {
            throw new CommandError('file_too_large', `File exceeds ${maxBytes} bytes`);
        }

        this.metrics.recordMemoryRead(this.source, remembered.byteLength);

        return remembered;
    }

    /** Like `read`, but also fails when the file is not text; see `decodeTextFile`. */
    public async readText(options: FileTarget & { maxBytes: Bytes }): Promise<string> {
        const bytes = await this.read(options);

        return decodeTextFile(bytes, options.maxBytes);
    }

    /**
     * The parsed frontmatter of a note. Only the first call for a note reads the file. Fails with `not_found` when
     * there is no such note, and with `conflict` when its frontmatter is not valid.
     */
    public async readFrontmatter({ path, execution }: FileTarget): Promise<NoteFrontmatter> {
        assertPlainPath(path);
        let parsed = this.memory.getFrontmatter(path);

        if (parsed === undefined) {
            const bytes = await this.read({
                path,
                maxBytes: MAX_FILE_BYTES,
                execution,
            });

            parsed = this.memory.getFrontmatter(path) ?? parseFrontmatterBytes(bytes);
        }

        if (parsed.type === 'invalid') {
            throw new CommandError('conflict', `The frontmatter of "${path}" is not valid: ${parsed.message}`);
        }

        return parsed.frontmatter;
    }

    /**
     * The links of a note, found once for each version of it. Fails with `not_found` when there is no such note, and
     * when it is not text.
     */
    public async readLinks({ path, execution }: FileTarget): Promise<NoteLinks> {
        assertPlainPath(path);
        const remembered = this.memory.getLinks(path);

        if (remembered !== undefined) {
            return remembered;
        }

        const bytes = await this.read({
            path,
            maxBytes: MAX_FILE_BYTES,
            execution,
        });

        return this.memory.getLinks(path) ?? parseLinksBytes(bytes);
    }

    /**
     * A part of a file, with the size and the hash of the whole file, for files too large to keep in
     * memory, so it always reads the disk. `maxBytes` limits the whole file. Fails with `not_found` when there is no such file.
     */
    public async readPart({
        path, offset, length, maxBytes, execution,
    }: FileTarget & { offset: Bytes; length: Bytes; maxBytes: Bytes }): Promise<FilePart> {
        assertPlainPath(path);
        const startedAt = performance.now();
        const part = await this.readExistingFile({
            path,
            execution,
            run: async (absolutePath) => {
                const filePart = await readFilePart({
                    absolutePath,
                    offset,
                    length,
                    maxBytes,
                    execution,
                });

                this.compareWithIndex(path, filePart.hash);

                return filePart;
            },
        });

        this.reportDiskRead(part.size, startedAt);

        return part;
    }

    /** Only for a synced file, without the disk. Fails with `not_found` when there is no such file. */
    public async stat({ path, execution }: FileTarget): Promise<VaultFileStats> {
        assertPlainPath(path);
        await execution.checkpoint();
        const stats = this.memory.tree.getFileStats(path);

        if (stats === null) {
            throw new CommandError('not_found', 'File does not exist');
        }

        return stats;
    }

    /**
     * The synced files and folders directly in `folder`, in no particular order, without the disk.
     * Fails with `not_found` when there is no such folder.
     */
    public async listFolder({ folder, execution }: { folder: RelativePath; execution: CommandExecution }): Promise<VaultFolderEntry[]> {
        await this.assertFolderInTree(folder, execution);

        return this.memory.tree.listFolder(folder);
    }

    /**
     * Every synced file and folder below `folder`, at any depth, without the disk. Fails with `not_found` when there
     * is no such folder.
     */
    public async list({
        folder, filters, execution,
    }: {
        folder: RelativePath;
        filters: WalkDirectoryFilters;
        execution: CommandExecution;
    }): Promise<VaultFileList> {
        await this.assertFolderInTree(folder, execution);

        return this.memory.tree.list(folder, filters);
    }

    /** Reads the whole vault from the disk, to compare it with the index. A file that disappears meanwhile is left out. */
    public async listDisk({ filters, execution }: {
        filters: WalkDirectoryFilters;
        execution: CommandExecution;
    }): Promise<{ files: VaultDiskFile[]; folders: RelativePath[]; errors: WalkDirectoryError[] }> {
        const {
            files: paths, folders, errors,
        } = await walkDirectory(this.root, '', filters, execution);
        const files: VaultDiskFile[] = [];

        for (const path of paths) {
            execution.throwIfAborted();
            const absolutePath = join(this.root, path);

            try {
                const stats = await lstat(absolutePath);

                if (stats.isFile()) {
                    files.push({
                        path,
                        size: stats.size,
                        createdAt: stats.birthtime,
                        modifiedAt: stats.mtime,
                    });
                }
            } catch (error) {
                if (!isNotFoundError(error)) {
                    throw error;
                }
            }
        }

        return {
            files,
            folders,
            errors,
        };
    }

    /**
     * Runs `run` while no feature of the service writes to `paths`. Fails with `conflict` when one of them is being
     * written now.
     */
    public runWithoutOtherWrites<T>({
        paths, execution, run,
    }: {
        paths: readonly RelativePath[];
        execution: CommandExecution;
        run: () => Promise<T>;
    }): Promise<T> {
        return withExclusiveFileWrites({
            paths: paths.map((path) => join(this.root, path)),
            execution,
            run,
        });
    }

    /** For files that another program changed on the disk: the next read of each one reads the disk. */
    public forgetContents(paths: readonly RelativePath[]): void {
        paths.forEach((path) => this.memory.forget(path));
    }

    /** Tells the listeners of the store about a change that another program made on the disk. */
    public reportDiskChange(path: RelativePath, operation: VaultWriteOperation): void {
        this.notifyChange({
            path,
            operation,
            source: this.source,
        });
    }

    /**
     * Saves a file that a device sent, with its times. `expectedHash` is `null` for a new file. Fails like `write`.
     */
    public async writeFromDevice({
        path, content, deviceTimes, expectedHash, execution,
    }: FileTarget & {
        content: Uint8Array;
        deviceTimes: VaultDeviceTimes;
        expectedHash: Sha256Hash | null;
    }): Promise<void> {
        assertPlainPath(path);

        const file = {
            path,
            content,
            deviceTimes,
            execution,
        };

        try {
            await this.runWithoutOtherWrites({
                paths: [path],
                execution,
                run: () => expectedHash === null
                    ? this.createFile(file)
                    : this.replaceFile({
                        ...file,
                        expectedHash,
                    }),
            });
        } catch (error) {
            // The same as in `write`.
            this.memory.forget(path);
            throw error;
        }
    }

    /** Also creates its missing parent folders. Fails with `already_exists` when something is at the path. */
    public async createFolder({ path, execution }: FileTarget): Promise<void> {
        assertPlainPath(path);
        await this.publishNewFile({
            path,
            execution,
            publish: (absolutePath) => mkdir(absolutePath),
        });
        saveNewFolderToIndex({
            index: this.index,
            path,
            source: this.source,
        });
    }

    /** Fails with `not_found` when there is no such folder, and with `conflict` when something is in it. */
    public async deleteFolder({ path, execution }: FileTarget): Promise<void> {
        assertPlainPath(path);
        const absolutePath = await this.assertFolder({
            path,
            execution,
        });
        // Not `listFolder`: it leaves out the symbolic links.
        const names = await readdir(absolutePath);

        execution.throwIfAborted();
        if (names.length > 0) {
            throw new CommandError('conflict', `Folder "${path}" is not empty`);
        }

        saveFolderDeletionToIndex({
            index: this.index,
            path,
            source: this.source,
        });
        await rmdir(absolutePath);
    }

    /**
     * Makes all the writes of one command, in the given order. No other write of the service touches
     * these files meanwhile, and every write is checked before the first one is made. So nothing is
     * written when one of them fails with:
     *
     * - `conflict`: a file no longer has its `expectedHash`, or another command is writing it;
     * - `already_exists`: something is at the path of a new file;
     * - `not_found`: there is no file to change.
     *
     * It is not a transaction: a crash, a cancelled command, or another program that changes a file
     * after the check can leave only the first writes made.
     */
    public async write({ writes, execution }: { writes: readonly VaultWrite[]; execution: CommandExecution }): Promise<void> {
        const paths = writes.flatMap(pathsOf);

        paths.forEach(assertPlainPath);

        if (new Set(paths).size < paths.length) {
            throw invalidArguments('Each file can be in only one of the writes');
        }

        if (paths.some((path) => paths.some((other) => other.startsWith(`${path}/`)))) {
            throw invalidArguments('One path cannot be both a file and a folder in the same command');
        }

        try {
            await withExclusiveFileWrites({
                paths: paths.map((path) => join(this.root, path)),
                execution,
                run: async () => {
                    await this.assertWritesPossible(writes, execution);

                    for (const write of writes) {
                        await this.makeWrite(write, execution);
                    }
                },
            });
        } catch (error) {
            // The write could be based on an old copy: the caller must read the disk before a retry.
            this.forgetContents(paths);
            throw error;
        }
    }

    private async readAndRemember({
        path, execution, maxBytes,
    }: FileTarget & { maxBytes: Bytes }): Promise<Buffer> {
        const startedAt = performance.now();
        const bytes = await this.readExistingFile({
            path,
            execution,
            run: async (absolutePath) => {
                const currentBytes = await this.readWholeFile({
                    path,
                    absolutePath,
                    execution,
                    maxBytes,
                });

                // Under the lock: after it, these bytes could replace newer ones of a write.
                this.memory.remember(path, currentBytes);

                return currentBytes;
            },
        });

        this.reportDiskRead(bytes.byteLength, startedAt);

        return bytes;
    }

    private async readWholeFile({
        path, absolutePath, execution, maxBytes,
    }: FileTarget & { absolutePath: AbsolutePath; maxBytes: Bytes }): Promise<Buffer> {
        const bytes = await readFileBytes(absolutePath, execution, maxBytes);
        const hash = hashBytes(bytes);

        this.compareWithIndex(path, hash);

        return bytes;
    }

    /** `hash` is of the file on the disk, `null` when it is missing. */
    private compareWithIndex(path: RelativePath, hash: Sha256Hash | null): void {
        const entry = this.index.getRow(path)?.entry;
        const expectedHash = entry?.type === 'file' ? entry.hash : null;

        if (hash !== expectedHash && isSyncedFile(path)) {
            this.notifyDiskDifference();
        }
    }

    /** Like `withExistingFile`, while no other command writes the file. */
    private readExistingFile<T>(options: FileTarget & { run: (absolutePath: AbsolutePath) => Promise<T> }): Promise<T> {
        return withSharedFileRead({
            path: join(this.root, options.path),
            execution: options.execution,
            run: () => this.withExistingFile(options),
        });
    }

    /** Runs `run` for a regular file, and fails with `not_found` when it is missing or disappears meanwhile. */
    private async withExistingFile<T>({
        path, execution, run,
    }: FileTarget & { run: (absolutePath: AbsolutePath, stats: Stats) => Promise<T> }): Promise<T> {
        try {
            const absolutePath = await assertNoSymlinkOnPath({
                root: this.root,
                relativePath: path,
                execution,
            });
            const stats = await stat(absolutePath);

            if (!stats.isFile()) {
                throw new CommandError('not_found', 'Path is not a regular file');
            }

            return await run(absolutePath, stats);
        } catch (error) {
            execution.throwIfAborted();
            if (isNotFoundError(error)) {
                this.compareWithIndex(path, null);
                throw new CommandError('not_found', 'File does not exist');
            }

            throw error;
        }
    }

    /** Fails with `conflict` when the current contents, from the memory or else from the disk, have another hash. */
    private async readExpectedVersion({
        path, execution, expectedHash,
    }: FileTarget & { expectedHash: string }): Promise<{ absolutePath: AbsolutePath; stats: Stats }> {
        const {
            absolutePath, stats, bytes,
        } = await this.withExistingFile({
            path,
            execution,
            run: async (currentPath, currentStats) => {
                return {
                    absolutePath: currentPath,
                    stats: currentStats,
                    bytes: this.memory.getContent(path) ?? await this.readWholeFile({
                        path,
                        absolutePath: currentPath,
                        execution,
                        maxBytes: Infinity,
                    }),
                };
            },
        });

        try {
            assertByteHash(bytes, expectedHash);
        } catch (error) {
            this.metrics.recordConflict(this.source);
            throw error;
        }

        return {
            absolutePath,
            stats,
        };
    }

    private async assertFolderInTree(folder: RelativePath, execution: CommandExecution): Promise<void> {
        assertPlainPath(folder);
        await execution.checkpoint();

        if (!this.memory.tree.hasFolder(folder)) {
            throw new CommandError('not_found', `Folder "${folder}" does not exist`);
        }
    }

    private async assertFolder({ path, execution }: FileTarget): Promise<AbsolutePath> {
        try {
            const absolutePath = await assertNoSymlinkOnPath({
                root: this.root,
                relativePath: path,
                execution,
            });
            const stats = await stat(absolutePath);

            if (!stats.isDirectory()) {
                throw new CommandError('not_found', `"${path}" is not a folder`);
            }

            return absolutePath;
        } catch (error) {
            execution.throwIfAborted();
            if (isNotFoundError(error)) {
                throw new CommandError('not_found', `Folder "${path}" does not exist`);
            }

            throw error;
        }
    }

    private async assertNothingAt({ path, execution }: FileTarget): Promise<void> {
        const absolutePath = join(this.root, path);

        try {
            await lstat(absolutePath);
        } catch (error) {
            execution.throwIfAborted();
            if (isNotFoundError(error)) {
                return;
            }

            throw error;
        }

        throw new CommandError('already_exists', `"${path}" already exists`);
    }

    private async assertWritesPossible(writes: readonly VaultWrite[], execution: CommandExecution): Promise<void> {
        const newPaths = writes.map(newPathOf).filter((path) => path !== null);

        for (const write of writes) {
            if (write.operation !== 'create') {
                await this.readExpectedVersion({
                    path: write.path,
                    execution,
                    expectedHash: write.expectedHash,
                });
            }
        }

        for (const path of newPaths) {
            await this.assertNothingAt({
                path,
                execution,
            });
        }

        // The last check, because it creates the missing folders.
        for (const path of newPaths) {
            await prepareNewFilePath({
                root: this.root,
                relativePath: path,
                execution,
            });
        }
    }

    private async makeWrite(write: VaultWrite, execution: CommandExecution): Promise<void> {
        switch (write.operation) {
        case 'create':
            await this.createFile({
                ...write,
                deviceTimes: null,
                execution,
            });
            break;
        case 'replace':
            await this.replaceFile({
                ...write,
                deviceTimes: null,
                execution,
            });
            break;
        case 'remove':
            await this.removeFile({
                ...write,
                execution,
            });
            break;
        case 'move':
            await this.moveFile({
                ...write,
                execution,
            });
            break;
        }
    }

    private async createFile({
        path, content, deviceTimes, execution,
    }: FileTarget & FileContent): Promise<void> {
        const startedAt = performance.now();

        const stats = await this.publishNewFile({
            path,
            execution,
            publish: (absolutePath) => createFileIfNotExists({
                absolutePath,
                content,
                modifiedAt: getModificationDate(deviceTimes),
                signal: execution.signal,
            }),
        });

        this.rememberWritten(path, content);
        this.saveToIndex({
            path,
            hash: hashBytes(content),
            stats,
            deviceTimes,
        });
        this.reportWrite({
            path,
            execution,
            operation: 'create',
            bytes: content.byteLength,
            startedAt,
        });
    }

    private async replaceFile({
        path, content, deviceTimes, expectedHash, execution,
    }: FileTarget & FileContent & { expectedHash: string }): Promise<void> {
        const startedAt = performance.now();
        const { absolutePath } = await this.readExpectedVersion({
            path,
            execution,
            expectedHash,
        });
        const hash = hashBytes(content);

        if (hash === expectedHash) {
            this.rememberWritten(path, content);
            this.metrics.recordUnchangedWrite(this.source);

            return;
        }

        const stats = await replaceFileAtomically({
            absolutePath,
            content,
            modifiedAt: getModificationDate(deviceTimes),
            signal: execution.signal,
        });

        this.rememberWritten(path, content);
        this.saveToIndex({
            path,
            hash,
            stats,
            deviceTimes,
        });
        this.reportWrite({
            path,
            execution,
            operation: 'replace',
            bytes: content.byteLength,
            startedAt,
        });
    }

    private async removeFile({
        path, expectedHash, execution,
    }: FileTarget & { expectedHash: string }): Promise<void> {
        const startedAt = performance.now();
        const { absolutePath } = await this.readExpectedVersion({
            path,
            execution,
            expectedHash,
        });

        execution.throwIfAborted();
        saveDeletionToIndex({
            index: this.index,
            path,
            source: this.source,
        });
        await unlink(absolutePath);
        this.memory.forget(path);
        this.reportWrite({
            path,
            execution,
            operation: 'remove',
            bytes: 0,
            startedAt,
        });
    }

    private async moveFile({
        path, newPath, expectedHash, execution,
    }: FileTarget & { newPath: RelativePath; expectedHash: string }): Promise<void> {
        const createStartedAt = performance.now();
        const { absolutePath: oldAbsolutePath, stats } = await this.readExpectedVersion({
            path,
            execution,
            expectedHash,
        });

        // `link` fails when the new path is taken, while `rename` would overwrite it.
        await this.publishNewFile({
            path: newPath,
            execution,
            publish: (newAbsolutePath) => link(oldAbsolutePath, newAbsolutePath),
        });
        this.memory.forget(newPath);
        this.saveToIndex({
            path: newPath,
            hash: expectedHash,
            stats,
            deviceTimes: null,
        });
        this.reportWrite({
            path: newPath,
            execution,
            operation: 'create',
            bytes: 0,
            startedAt: createStartedAt,
        });

        const removeStartedAt = performance.now();

        saveDeletionToIndex({
            index: this.index,
            path,
            source: this.source,
        });
        await unlink(oldAbsolutePath);
        this.memory.forget(path);
        this.reportWrite({
            path,
            execution,
            operation: 'remove',
            bytes: 0,
            startedAt: removeStartedAt,
        });
    }

    /** Runs `publish`, which must fail with `EEXIST` instead of overwriting, for a new file. */
    private async publishNewFile<T>({
        path, execution, publish,
    }: FileTarget & { publish: (absolutePath: AbsolutePath) => Promise<T> }): Promise<T> {
        const absolutePath = await prepareNewFilePath({
            root: this.root,
            relativePath: path,
            execution,
        });

        try {
            return await publish(absolutePath);
        } catch (error) {
            execution.throwIfAborted();
            if (isAlreadyExistsError(error)) {
                throw new CommandError('already_exists', `"${path}" already exists`);
            }

            throw error;
        }
    }

    /** `stats` must be of the contents with this `hash`. */
    private saveToIndex({
        path, hash, stats, deviceTimes,
    }: {
        path: RelativePath;
        hash: Sha256Hash;
        stats: Stats;
        deviceTimes: VaultDeviceTimes | null;
    }): void {
        const {
            size, birthtime, mtime,
        } = stats;

        saveWrittenFileToIndex({
            index: this.index,
            path,
            source: this.source,
            file: {
                type: 'file',
                hash,
                size,
                // The disk cannot save another creation time.
                createdAt: deviceTimes?.createdAt ?? birthtime.getTime(),
                modifiedAt: mtime.getTime(),
            },
        });
    }

    private rememberWritten(path: RelativePath, content: Uint8Array): void {
        // A copy, because the caller can use its own bytes again.
        const copy = Buffer.from(content);

        this.memory.remember(path, copy);
    }

    private reportDiskRead(bytes: Bytes, startedAt: Milliseconds): void {
        const duration = millisecondsSince(startedAt);

        this.metrics.recordDiskRead({
            source: this.source,
            bytes,
            duration,
        });
    }

    private reportWrite({
        path, execution, operation, bytes, startedAt,
    }: FileTarget & { operation: VaultWriteOperation; bytes: Bytes; startedAt: Milliseconds }): void {
        const duration = millisecondsSince(startedAt);

        this.metrics.recordWrite({
            source: this.source,
            operation,
            bytes,
            duration,
        });
        execution.updateChangedFilesList(path);
        this.notifyChange({
            path,
            operation,
            source: this.source,
        });
    }
}
