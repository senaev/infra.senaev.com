import { rmSync } from 'node:fs';
import {
    readdir, readFile, rm, symlink, utimes, writeFile,
} from 'node:fs/promises';
import { setImmediate } from 'node:timers/promises';

import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { MAX_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';
import { MILLISECONDS_IN_DAY } from 'senaev-utils/src/types/Time/const';
import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';

import { hashBytes } from './fileBytes';
import type { VaultChange, VaultWrite } from './VaultFileManager';

vi.mock('../logger', () => {
    return {
        logger: {
            error: vi.fn(),
            info: vi.fn(),
        },
    };
});

const OLD = Buffer.from('old\n');
const NEW = Buffer.from('new\n');
const OLD_HASH = hashBytes(OLD);
const NEW_HASH = hashBytes(NEW);

let vault: TestVault;

async function setUp(initialFiles: Record<string, string | Uint8Array>) {
    vault = await createTestVault(initialFiles);
    const { store } = vault;
    const changes: VaultChange[] = [];
    const changedPaths: string[] = [];

    store.onChange((change) => {
        changes.push(change);
    });

    return {
        store,
        files: store.createFileManagerForSource('mcp'),
        changes,
        changedPaths,
        execution: createCommandExecution({
            updateChangedFilesList: (path) => {
                changedPaths.push(path);
            },
        }),
    };
}

function textOf(path: string): Promise<string> {
    const absolutePath = vault.path(path);

    return readFile(absolutePath, 'utf8');
}

describe('VaultStore', () => {
    afterEach(() => vault.remove());

    describe('read', () => {
        it('returns the bytes of the file', async () => {
            const bytes = Buffer.from([
                0,
                255,
                10,
            ]);
            const { files, execution } = await setUp({ 'a/image.png': bytes });

            const result = await files.read({
                path: 'a/image.png',
                maxBytes: MAX_FILE_BYTES,
                execution,
            });

            expect(result).toEqual(bytes);
        });

        it.each([
            {
                name: 'a missing file',
                path: 'missing.md',
                maxBytes: MAX_FILE_BYTES,
                code: 'not_found',
            },
            {
                name: 'a folder',
                path: 'folder',
                maxBytes: MAX_FILE_BYTES,
                code: 'not_found',
            },
            {
                name: 'a file over the limit',
                path: 'folder/note.md',
                maxBytes: 3,
                code: 'file_too_large',
            },
        ])('refuses $name', async ({
            path, maxBytes, code,
        }) => {
            const { files, execution } = await setUp({ 'folder/note.md': OLD });

            const reading = files.read({
                path,
                maxBytes,
                execution,
            });

            await expect(reading).rejects.toMatchObject({ code });
        });

        it('does not keep the old contents in memory when a write starts during the read', async () => {
            const { files, execution } = await setUp({ 'note.md': OLD });
            const firstPartRead = Promise.withResolvers<void>();
            const pause = Promise.withResolvers<void>();
            // The first one is before the first part of the file, the second one is after it.
            const checkpoint = vi.fn(execution.checkpoint)
                .mockImplementationOnce(execution.checkpoint)
                .mockImplementationOnce(() => {
                    firstPartRead.resolve();

                    return pause.promise;
                });
            const target = {
                path: 'note.md',
                maxBytes: MAX_FILE_BYTES,
            };
            const reading = files.read({
                ...target,
                execution: {
                    ...execution,
                    checkpoint,
                },
            });

            await firstPartRead.promise;
            const writing = files.write({
                writes: [
                    {
                        operation: 'replace',
                        path: 'note.md',
                        content: NEW,
                        expectedHash: OLD_HASH,
                    },
                ],
                execution,
            });

            // Long enough for the whole write, if it did not wait for the read.
            for (let turn = 0; turn < 100; turn += 1) {
                await setImmediate();
            }

            pause.resolve();
            const result = await reading;

            await writing;
            const resultAfterWrite = await files.read({
                ...target,
                execution,
            });

            expect(result).toEqual(OLD);
            expect(resultAfterWrite).toEqual(NEW);
        });

        it('does not follow a symbolic link', async () => {
            const { files, execution } = await setUp({ 'note.md': OLD });
            const notePath = vault.path('note.md');
            const linkPath = vault.path('link.md');

            await symlink(notePath, linkPath);
            const reading = files.read({
                path: 'link.md',
                maxBytes: MAX_FILE_BYTES,
                execution,
            });

            await expect(reading).rejects.toMatchObject({ code: 'forbidden_path' });
        });
    });

    describe('memory', () => {
        const OTHER = Buffer.from('changed by another program\n');

        async function setUpNote(content: Uint8Array) {
            const {
                store, files, execution,
            } = await setUp({ 'note.md': content });
            const telegramFiles = store.createFileManagerForSource('telegram');
            const target = {
                path: 'note.md',
                execution,
            };
            const readWith = (manager: typeof files) => manager.read({
                ...target,
                maxBytes: MAX_FILE_BYTES,
            });

            return {
                files,
                execution,
                target,
                read: () => readWith(files),
                readByTelegram: () => readWith(telegramFiles),
                write: (write: VaultWrite) => files.write({
                    writes: [write],
                    execution,
                }),
                changeOnDisk: () => {
                    const notePath = vault.path('note.md');

                    return writeFile(notePath, OTHER);
                },
                metricLines: async () => {
                    const metrics = await store.renderMetrics();

                    return metrics.split('\n');
                },
            };
        }

        beforeEach(() => {
            vi.useFakeTimers({
                toFake: [
                    'performance',
                    'setTimeout',
                    'clearTimeout',
                ],
            });
            // The fake clock starts at 0, which lru-cache takes for "no start time".
            vi.advanceTimersByTime(1);
        });

        afterEach(() => {
            vi.useRealTimers();
        });

        it('serves a file to all features for one day after its last use', async () => {
            const {
                read, readByTelegram, changeOnDisk, metricLines,
            } = await setUpNote(OLD);

            await read();
            await changeOnDisk();
            vi.advanceTimersByTime(MILLISECONDS_IN_DAY - 1);
            const onFirstDay = await readByTelegram();

            vi.advanceTimersByTime(MILLISECONDS_IN_DAY - 1);
            const onSecondDay = await readByTelegram();
            const linesBefore = await metricLines();

            vi.advanceTimersByTime(MILLISECONDS_IN_DAY + 1);
            const linesAfter = await metricLines();
            const late = await readByTelegram();

            expect(onFirstDay).toEqual(OLD);
            expect(onSecondDay).toEqual(OLD);
            expect(late).toEqual(OTHER);
            const expectedLinesBefore = expect.arrayContaining([
                'obsidian_vault_store_reads_total{source="mcp",from="disk"} 1',
                'obsidian_vault_store_reads_total{source="telegram",from="memory"} 2',
                'obsidian_vault_store_read_bytes_total{source="telegram",from="memory"} 8',
                'obsidian_vault_store_memory_files 1',
                'obsidian_vault_store_memory_bytes 4',
            ]);
            const expectedLinesAfter = expect.arrayContaining([
                'obsidian_vault_store_memory_files 0',
                'obsidian_vault_store_memory_bytes 0',
                'obsidian_vault_store_memory_removals_total{reason="age"} 1',
            ]);

            expect(linesBefore).toEqual(expectedLinesBefore);
            expect(linesAfter).toEqual(expectedLinesAfter);
        });

        it('serves the written contents, also when the caller changes its bytes later', async () => {
            const { read, write } = await setUpNote(OLD);
            const content = Buffer.from(NEW);

            await read();
            await write({
                operation: 'replace',
                path: 'note.md',
                content,
                expectedHash: OLD_HASH,
            });
            content.fill(0);
            const result = await read();

            expect(result).toEqual(NEW);
        });

        it('does not serve a removed file', async () => {
            const { read, write } = await setUpNote(OLD);

            await read();
            await write({
                operation: 'remove',
                path: 'note.md',
                expectedHash: OLD_HASH,
            });
            const reading = read();

            await expect(reading).rejects.toMatchObject({ code: 'not_found' });
        });

        it('does not serve a moved file at its old path', async () => {
            const { read, write } = await setUpNote(OLD);

            await read();
            await write({
                operation: 'move',
                path: 'note.md',
                newPath: 'moved.md',
                expectedHash: OLD_HASH,
            });
            const reading = read();

            await expect(reading).rejects.toMatchObject({ code: 'not_found' });
        });

        it('compares a write with the memory', async () => {
            const {
                read, write, changeOnDisk,
            } = await setUpNote(OLD);

            await read();
            await changeOnDisk();
            await write({
                operation: 'replace',
                path: 'note.md',
                content: NEW,
                expectedHash: OLD_HASH,
            });
            const text = await textOf('note.md');

            expect(text).toBe('new\n');
        });

        it('reads the disk again after a conflict with the memory', async () => {
            const {
                read, write, changeOnDisk,
            } = await setUpNote(OLD);
            const otherHash = hashBytes(OTHER);

            await read();
            await changeOnDisk();
            const writing = write({
                operation: 'replace',
                path: 'note.md',
                content: NEW,
                expectedHash: otherHash,
            });

            await expect(writing).rejects.toMatchObject({ code: 'conflict' });
            const result = await read();

            expect(result).toEqual(OTHER);
        });

        it('applies the size limit of the reader to a file in memory', async () => {
            const {
                files, target, read,
            } = await setUpNote(OLD);

            await read();
            const reading = files.read({
                ...target,
                maxBytes: 3,
            });

            await expect(reading).rejects.toMatchObject({ code: 'file_too_large' });
        });

        it('keeps the frontmatter of a note longer than its contents', async () => {
            const note = Buffer.from('---\nscore: 7\n---\ntext\n');
            const {
                files, target, changeOnDisk, metricLines,
            } = await setUpNote(note);

            await files.readFrontmatter(target);
            await changeOnDisk();
            vi.advanceTimersByTime(MILLISECONDS_IN_DAY + 1);
            const frontmatter = await files.readFrontmatter(target);
            const lines = await metricLines();

            expect(frontmatter).toEqual({ score: 7 });
            const expectedLines = expect.arrayContaining([
                'obsidian_vault_store_memory_files 0',
                'obsidian_vault_store_memory_frontmatters 1',
            ]);

            expect(lines).toEqual(expectedLines);
        });

        it('has the frontmatter of the written version', async () => {
            const note = Buffer.from('---\nscore: 7\n---\n');
            const {
                files, target, write,
            } = await setUpNote(note);

            await files.readFrontmatter(target);
            await write({
                operation: 'replace',
                path: 'note.md',
                content: Buffer.from('---\nscore: 8\n---\n'),
                expectedHash: hashBytes(note),
            });
            const frontmatter = await files.readFrontmatter(target);

            expect(frontmatter).toEqual({ score: 8 });
        });

        it('reads the frontmatter again after the contents are forgotten', async () => {
            const note = Buffer.from('---\nscore: 7\n---\n');
            const {
                files, target, changeOnDisk,
            } = await setUpNote(note);

            await files.readFrontmatter(target);
            await changeOnDisk();
            vault.store.forDiskCheck.forgetContents(['note.md']);
            const frontmatter = await files.readFrontmatter(target);

            expect(frontmatter).toBeNull();
        });

        it('has no frontmatter of a removed note', async () => {
            const {
                files, target, write,
            } = await setUpNote(OLD);

            await files.readFrontmatter(target);
            await write({
                operation: 'remove',
                path: 'note.md',
                expectedHash: OLD_HASH,
            });
            const reading = files.readFrontmatter(target);

            await expect(reading).rejects.toMatchObject({ code: 'not_found' });
        });

        it('refuses frontmatter that is not valid YAML', async () => {
            const note = Buffer.from('---\nscore: [\n---\n');
            const { files, target } = await setUpNote(note);

            const reading = files.readFrontmatter(target);

            await expect(reading).rejects.toMatchObject({ code: 'conflict' });
        });

        it('keeps the links of a note longer than its contents', async () => {
            const note = Buffer.from('[[Target]]\n');
            const {
                files, target, changeOnDisk, metricLines,
            } = await setUpNote(note);

            const first = await files.readLinks(target);

            await changeOnDisk();
            vi.advanceTimersByTime(MILLISECONDS_IN_DAY + 1);
            const second = await files.readLinks(target);
            const lines = await metricLines();

            expect(second).toBe(first);
            expect(second).toMatchObject({
                hash: hashBytes(note),
                links: [{ target: 'Target' }],
            });
            expect(lines).toContain('obsidian_vault_store_memory_notes_with_links 1');
        });

        it('keeps the links when the same version is read from the disk again', async () => {
            const note = Buffer.from('[[Target]]\n');
            const {
                files, target, read,
            } = await setUpNote(note);

            const first = await files.readLinks(target);

            vi.advanceTimersByTime(MILLISECONDS_IN_DAY + 1);
            await read();
            const second = await files.readLinks(target);

            expect(second).toBe(first);
        });

        it('has the links of the written version', async () => {
            const note = Buffer.from('[[Old]]\n');
            const newNote = Buffer.from('[[New]]\n');
            const {
                files, target, write,
            } = await setUpNote(note);

            await files.readLinks(target);
            await write({
                operation: 'replace',
                path: 'note.md',
                content: newNote,
                expectedHash: hashBytes(note),
            });
            const links = await files.readLinks(target);

            expect(links).toMatchObject({
                hash: hashBytes(newNote),
                links: [{ target: 'New' }],
            });
        });
    });

    describe('readText', () => {
        it('returns the text of the file', async () => {
            const { files, execution } = await setUp({ 'note.md': 'текст\r\n' });

            const result = await files.readText({
                path: 'note.md',
                maxBytes: MAX_FILE_BYTES,
                execution,
            });

            expect(result).toBe('текст\r\n');
        });

        it('refuses a binary file', async () => {
            const { files, execution } = await setUp({ 'note.md': 'a\0b' });

            const reading = files.readText({
                path: 'note.md',
                maxBytes: MAX_FILE_BYTES,
                execution,
            });

            await expect(reading).rejects.toMatchObject({ code: 'binary_file' });
        });
    });

    describe('readPart', () => {
        it.each([
            {
                offset: 0,
                length: 3,
                expected: '012',
            },
            {
                offset: 8,
                length: 5,
                expected: '89',
            },
            {
                offset: 10,
                length: 5,
                expected: '',
            },
        ])('returns the part from $offset, with the size and hash of the whole file', async ({
            offset, length, expected,
        }) => {
            const { files, execution } = await setUp({ 'data.bin': '0123456789' });

            const result = await files.readPart({
                path: 'data.bin',
                offset,
                length,
                maxBytes: 10,
                execution,
            });

            const wholeFile = Buffer.from('0123456789');

            expect(result).toEqual({
                bytes: Buffer.from(expected),
                size: 10,
                hash: hashBytes(wholeFile),
            });
        });

        it.each([
            {
                path: 'missing.bin',
                maxBytes: MAX_FILE_BYTES,
                code: 'not_found',
            },
            {
                path: 'data.bin',
                maxBytes: 9,
                code: 'file_too_large',
            },
        ])('fails with $code', async ({
            path, maxBytes, code,
        }) => {
            const { files, execution } = await setUp({ 'data.bin': '0123456789' });

            const reading = files.readPart({
                path,
                offset: 0,
                length: 1,
                maxBytes,
                execution,
            });

            await expect(reading).rejects.toMatchObject({ code });
        });
    });

    describe('stat', () => {
        it('returns the size and the time of the last change', async () => {
            const { files, execution } = await setUp({ 'note.md': OLD });
            const notePath = vault.path('note.md');
            const modifiedAt = new Date('2026-01-02T03:04:05.000Z');

            await utimes(notePath, modifiedAt, modifiedAt);
            await vault.saveDiskToIndex();
            const result = await files.stat({
                path: 'note.md',
                execution,
            });

            expect(result).toEqual({
                size: OLD.byteLength,
                modifiedAt,
            });
        });

        it('refuses a folder', async () => {
            const { files, execution } = await setUp({ 'folder/note.md': OLD });

            const result = files.stat({
                path: 'folder',
                execution,
            });

            await expect(result).rejects.toMatchObject({ code: 'not_found' });
        });
    });

    describe('listFolder', () => {
        it('lists what the store has written', async () => {
            const { files, execution } = await setUp({
                'gone.md': OLD,
                'old.md': OLD,
            });
            const listRoot = () => files.listFolder({
                folder: '',
                execution,
            });

            await listRoot();
            await files.write({
                writes: [
                    {
                        operation: 'create',
                        path: 'folder/new.md',
                        content: NEW,
                    },
                    {
                        operation: 'remove',
                        path: 'gone.md',
                        expectedHash: OLD_HASH,
                    },
                    {
                        operation: 'move',
                        path: 'old.md',
                        newPath: 'moved.md',
                        expectedHash: OLD_HASH,
                    },
                ],
                execution,
            });
            const entries = await listRoot();

            expect(entries).toEqual([
                {
                    path: 'folder',
                    type: 'folder',
                },
                {
                    path: 'moved.md',
                    type: 'file',
                },
            ]);
        });

        it('refuses a missing folder', async () => {
            const { files, execution } = await setUp({ 'note.md': OLD });

            const listing = files.listFolder({
                folder: 'missing',
                execution,
            });

            await expect(listing).rejects.toMatchObject({ code: 'not_found' });
        });
    });

    describe('write: create', () => {
        it('creates the file with its folders and reports the change', async () => {
            const {
                files, execution, changes, changedPaths,
            } = await setUp({});

            await files.write({
                writes: [
                    {
                        operation: 'create',
                        path: 'a/b/note.md',
                        content: NEW,
                    },
                ],
                execution,
            });
            const text = await textOf('a/b/note.md');

            expect(text).toBe('new\n');
            expect(changes).toEqual([
                {
                    path: 'a/b/note.md',
                    operation: 'create',
                    source: 'mcp',
                },
            ]);
            expect(changedPaths).toContain('a/b/note.md');
        });

        it('never overwrites a file', async () => {
            const {
                files, execution, changes,
            } = await setUp({ 'note.md': OLD });

            const creating = files.write({
                writes: [
                    {
                        operation: 'create',
                        path: 'note.md',
                        content: NEW,
                    },
                ],
                execution,
            });

            await expect(creating).rejects.toMatchObject({ code: 'already_exists' });
            const text = await textOf('note.md');

            expect(text).toBe('old\n');
            expect(changes).toEqual([]);
        });
    });

    describe('write: replace', () => {
        const replaceOldWithNew: VaultWrite = {
            operation: 'replace',
            path: 'note.md',
            content: NEW,
            expectedHash: OLD_HASH,
        };

        it('replaces the expected version and leaves no temporary file', async () => {
            const {
                files, execution, changes,
            } = await setUp({ 'note.md': OLD });

            await files.write({
                writes: [replaceOldWithNew],
                execution,
            });
            const text = await textOf('note.md');
            const names = await readdir(vault.root);

            expect(text).toBe('new\n');
            expect(names).toEqual(['note.md']);
            expect(changes).toEqual([
                {
                    path: 'note.md',
                    operation: 'replace',
                    source: 'mcp',
                },
            ]);
        });

        it('keeps a newer version and returns its hash', async () => {
            const {
                files, execution, changes,
            } = await setUp({ 'note.md': NEW });

            const replacing = files.write({
                writes: [
                    {
                        operation: 'replace',
                        path: 'note.md',
                        content: Buffer.from('mine\n'),
                        expectedHash: OLD_HASH,
                    },
                ],
                execution,
            });

            await expect(replacing).rejects.toMatchObject({
                code: 'conflict',
                details: { currentHash: NEW_HASH },
            });
            const text = await textOf('note.md');

            expect(text).toBe('new\n');
            expect(changes).toEqual([]);
        });

        it('does not write the same content again', async () => {
            const {
                files, execution, changes, changedPaths,
            } = await setUp({ 'note.md': OLD });

            await files.write({
                writes: [
                    {
                        operation: 'replace',
                        path: 'note.md',
                        content: OLD,
                        expectedHash: OLD_HASH,
                    },
                ],
                execution,
            });

            expect(changes).toEqual([]);
            expect(changedPaths).toEqual([]);
        });

        it('does not create a missing file', async () => {
            const { files, execution } = await setUp({});

            const replacing = files.write({
                writes: [replaceOldWithNew],
                execution,
            });

            await expect(replacing).rejects.toMatchObject({ code: 'not_found' });
            const names = await readdir(vault.root);

            expect(names).toEqual([]);
        });

        it('writes nothing for a cancelled command', async () => {
            const { files } = await setUp({ 'note.md': OLD });
            const signal = AbortSignal.abort();

            const replacing = files.write({
                writes: [replaceOldWithNew],
                execution: createCommandExecution({ signal }),
            });

            await expect(replacing).rejects.toMatchObject({ name: 'AbortError' });
            const text = await textOf('note.md');

            expect(text).toBe('old\n');
        });
    });

    describe('write: remove', () => {
        const removeOld: VaultWrite = {
            operation: 'remove',
            path: 'note.md',
            expectedHash: OLD_HASH,
        };

        it('removes the expected version', async () => {
            const {
                files, execution, changes,
            } = await setUp({ 'note.md': OLD });

            await files.write({
                writes: [removeOld],
                execution,
            });
            const names = await readdir(vault.root);

            expect(names).toEqual([]);
            expect(changes).toEqual([
                {
                    path: 'note.md',
                    operation: 'remove',
                    source: 'mcp',
                },
            ]);
        });

        it('keeps a newer version', async () => {
            const { files, execution } = await setUp({ 'note.md': NEW });

            const removing = files.write({
                writes: [removeOld],
                execution,
            });

            await expect(removing).rejects.toMatchObject({ code: 'conflict' });
            const text = await textOf('note.md');

            expect(text).toBe('new\n');
        });
    });

    describe('write: move', () => {
        it('moves the file to a new folder and reports both paths', async () => {
            const {
                files, execution, changes,
            } = await setUp({ 'note.md': OLD });

            await files.write({
                writes: [
                    {
                        operation: 'move',
                        path: 'note.md',
                        newPath: 'folder/moved.md',
                        expectedHash: OLD_HASH,
                    },
                ],
                execution,
            });
            const text = await textOf('folder/moved.md');
            const names = await readdir(vault.root);

            expect(text).toBe('old\n');
            expect(names).toEqual(['folder']);
            expect(changes).toEqual([
                {
                    path: 'folder/moved.md',
                    operation: 'create',
                    source: 'mcp',
                },
                {
                    path: 'note.md',
                    operation: 'remove',
                    source: 'mcp',
                },
            ]);
        });

        it.each([
            {
                name: 'the new path is taken',
                expectedHash: OLD_HASH,
                code: 'already_exists',
            },
            {
                name: 'the file has a newer version',
                expectedHash: NEW_HASH,
                code: 'conflict',
            },
        ])('changes nothing when $name', async ({ expectedHash, code }) => {
            const {
                files, execution, changes,
            } = await setUp({
                'note.md': OLD,
                'taken.md': 'taken\n',
            });

            const moving = files.write({
                writes: [
                    {
                        operation: 'move',
                        path: 'note.md',
                        newPath: 'taken.md',
                        expectedHash,
                    },
                ],
                execution,
            });

            await expect(moving).rejects.toMatchObject({ code });
            const text = await textOf('note.md');
            const takenText = await textOf('taken.md');

            expect(text).toBe('old\n');
            expect(takenText).toBe('taken\n');
            expect(changes).toEqual([]);
        });
    });

    describe('write: several files', () => {
        const createFirst: VaultWrite = {
            operation: 'create',
            path: 'folder/first.md',
            content: NEW,
        };

        it('makes the writes in the given order', async () => {
            const {
                files, execution, changes,
            } = await setUp({
                'link.md': OLD,
                'old.md': OLD,
            });

            await files.write({
                writes: [
                    createFirst,
                    {
                        operation: 'replace',
                        path: 'link.md',
                        content: NEW,
                        expectedHash: OLD_HASH,
                    },
                    {
                        operation: 'remove',
                        path: 'old.md',
                        expectedHash: OLD_HASH,
                    },
                ],
                execution,
            });
            const reported = changes.map(({ operation, path }) => `${operation} ${path}`);

            expect(reported).toEqual([
                'create folder/first.md',
                'replace link.md',
                'remove old.md',
            ]);
        });

        it.each<{ name: string; last: VaultWrite; code: string }>([
            {
                name: 'has a newer version',
                last: {
                    operation: 'replace',
                    path: 'note.md',
                    content: NEW,
                    expectedHash: NEW_HASH,
                },
                code: 'conflict',
            },
            {
                name: 'is missing',
                last: {
                    operation: 'remove',
                    path: 'missing.md',
                    expectedHash: OLD_HASH,
                },
                code: 'not_found',
            },
            {
                name: 'already exists',
                last: {
                    operation: 'create',
                    path: 'note.md',
                    content: NEW,
                },
                code: 'already_exists',
            },
            {
                name: 'is behind a symbolic link',
                last: {
                    operation: 'create',
                    path: 'link/new.md',
                    content: NEW,
                },
                code: 'forbidden_path',
            },
            {
                name: 'is in two writes',
                last: createFirst,
                code: 'invalid_arguments',
            },
            {
                name: 'is the folder of another one',
                last: {
                    operation: 'create',
                    path: 'folder',
                    content: NEW,
                },
                code: 'invalid_arguments',
            },
        ])('writes nothing when the last file $name', async ({ last, code }) => {
            const {
                files, execution, changes,
            } = await setUp({
                'note.md': OLD,
                'target/note.md': OLD,
            });
            const targetPath = vault.path('target');
            const linkPath = vault.path('link');

            await symlink(targetPath, linkPath);
            const writing = files.write({
                writes: [
                    createFirst,
                    last,
                ],
                execution,
            });

            await expect(writing).rejects.toMatchObject({ code });
            expect(changes).toEqual([]);
        });

        it('refuses a command that shares a file with a running one, and writes none of its files', async () => {
            const { files, changes } = await setUp({ 'note.md': OLD });
            const replaceNote: VaultWrite = {
                operation: 'replace',
                path: 'note.md',
                content: NEW,
                expectedHash: OLD_HASH,
            };

            const running = files.write({
                writes: [replaceNote],
                execution: createCommandExecution(),
            });
            const late = files.write({
                writes: [
                    createFirst,
                    replaceNote,
                ],
                execution: createCommandExecution(),
            });

            await expect(late).rejects.toMatchObject({ code: 'conflict' });
            await running;
            const reported = changes.map(({ path }) => path);

            expect(reported).toEqual(['note.md']);
        });
    });

    describe('list', () => {
        it('lists the files that pass the filters', async () => {
            const { files, execution } = await setUp({
                'a/note.md': OLD,
                'a/image.png': OLD,
                '.trash/old.md': OLD,
            });

            const result = await files.list({
                folder: '',
                filters: {
                    includeFolder: (path) => !path.startsWith('.'),
                    includeFile: (path) => path.endsWith('.md'),
                },
                execution,
            });

            expect(result).toEqual({
                files: [
                    {
                        path: 'a/note.md',
                        size: OLD.byteLength,
                        modifiedAt: expect.any(Date) as Date,
                    },
                ],
                folders: ['a'],
            });
        });

        it.each([
            {
                name: 'a missing folder',
                folder: 'missing',
            },
            {
                name: 'a file',
                folder: 'folder/note.md',
            },
        ])('refuses $name', async ({ folder }) => {
            const { files, execution } = await setUp({ 'folder/note.md': OLD });
            const listing = files.list({
                folder,
                filters: {
                    includeFolder: () => true,
                    includeFile: () => true,
                },
                execution,
            });

            await expect(listing).rejects.toMatchObject({ code: 'not_found' });
        });
    });

    describe('forDiskCheck.list', () => {
        it('lists the files that pass the filters with their size and time', async () => {
            const { store, execution } = await setUp({
                'a/note.md': OLD,
                'a/image.png': OLD,
            });
            const modifiedAt = new Date('2026-01-02T03:04:05Z');
            const notePath = vault.path('a/note.md');
            const linkPath = vault.path('link.md');

            await utimes(notePath, modifiedAt, modifiedAt);
            await symlink(notePath, linkPath);

            const result = await store.forDiskCheck.list({
                filters: { includeFile: (path) => path.endsWith('.md') },
                execution,
            });

            expect(result).toEqual({
                files: [
                    {
                        path: 'a/note.md',
                        size: OLD.byteLength,
                        createdAt: expect.any(Date) as Date,
                        modifiedAt,
                    },
                ],
                folders: ['a'],
                errors: [],
            });
        });

        it('leaves out a file that disappears during the listing', async () => {
            const { store, execution } = await setUp({
                'gone.md': OLD,
                'note.md': OLD,
            });
            const gonePath = vault.path('gone.md');
            const result = await store.forDiskCheck.list({
                filters: {
                    includeFile: () => {
                        rmSync(gonePath, { force: true });

                        return true;
                    },
                },
                execution,
            });
            const paths = result.files.map(({ path }) => path);

            expect(paths).toEqual(['note.md']);
        });
    });

    describe('paths', () => {
        it.each([
            {
                path: '../outside.md',
                code: 'forbidden_path',
            },
            {
                path: './note.md',
                code: 'invalid_arguments',
            },
            {
                path: 'folder//note.md',
                code: 'invalid_arguments',
            },
            {
                path: '/note.md',
                code: 'invalid_arguments',
            },
        ])('refuses "$path" in every operation', async ({ path, code }) => {
            const {
                files, execution, changes,
            } = await setUp({ 'note.md': OLD });

            const reading = files.read({
                path,
                maxBytes: MAX_FILE_BYTES,
                execution,
            });

            await expect(reading).rejects.toMatchObject({ code });
            const readingPart = files.readPart({
                path,
                offset: 0,
                length: 1,
                maxBytes: MAX_FILE_BYTES,
                execution,
            });

            await expect(readingPart).rejects.toMatchObject({ code });
            const stats = files.stat({
                path,
                execution,
            });

            await expect(stats).rejects.toMatchObject({ code });
            const folderListing = files.listFolder({
                folder: path,
                execution,
            });

            await expect(folderListing).rejects.toMatchObject({ code });
            const listing = files.list({
                folder: path,
                filters: {
                    includeFolder: () => true,
                    includeFile: () => true,
                },
                execution,
            });

            await expect(listing).rejects.toMatchObject({ code });
            const writing = files.write({
                writes: [
                    {
                        operation: 'create',
                        path: 'first.md',
                        content: NEW,
                    },
                    {
                        operation: 'move',
                        path: 'note.md',
                        newPath: path,
                        expectedHash: OLD_HASH,
                    },
                ],
                execution,
            });

            await expect(writing).rejects.toMatchObject({ code });
            expect(changes).toEqual([]);
        });

        it('accepts a file name that starts with a space', async () => {
            const { files, execution } = await setUp({ ' note.md': OLD });

            const result = await files.read({
                path: ' note.md',
                maxBytes: MAX_FILE_BYTES,
                execution,
            });

            expect(result).toEqual(OLD);
        });
    });

    describe('onChange', () => {
        const createNote: VaultWrite = {
            operation: 'create',
            path: 'note.md',
            content: NEW,
        };

        it('finishes the write and calls the other listeners when one fails', async () => {
            const {
                store, files, execution,
            } = await setUp({});
            const listener = vi.fn();

            store.onChange(() => {
                throw new Error('broken listener');
            });
            store.onChange(listener);
            await files.write({
                writes: [createNote],
                execution,
            });

            expect(listener).toHaveBeenCalledTimes(1);
        });

        it('stops calling a removed listener', async () => {
            const {
                store, files, execution,
            } = await setUp({});
            const listener = vi.fn();
            const stop = store.onChange(listener);

            stop();
            await files.write({
                writes: [createNote],
                execution,
            });

            expect(listener).not.toHaveBeenCalled();
        });
    });

    describe('onDiskDifference', () => {
        /** A note that the index knows and the memory does not. */
        async function setUpSavedNote(path: string) {
            const {
                store, files, execution,
            } = await setUp({});
            const listener = vi.fn();

            await files.write({
                writes: [
                    {
                        operation: 'create',
                        path,
                        content: OLD,
                    },
                ],
                execution,
            });
            store.forDiskCheck.forgetContents([path]);
            store.onDiskDifference(listener);

            const target = {
                path,
                maxBytes: MAX_FILE_BYTES,
                execution,
            };

            return {
                listener,
                notePath: vault.path(path),
                read: () => files.read(target),
                readPart: () => files.readPart({
                    ...target,
                    offset: 0,
                    length: 1,
                }),
                replace: () => files.write({
                    writes: [
                        {
                            operation: 'replace',
                            path,
                            content: NEW,
                            expectedHash: OLD_HASH,
                        },
                    ],
                    execution,
                }),
            };
        }

        const ACTIONS = [
            'read',
            'readPart',
            'replace',
        ] as const;

        it.each(ACTIONS)('is silent when %s finds the contents of the index', async (action) => {
            const note = await setUpSavedNote('note.md');

            await note[action]();

            expect(note.listener).not.toHaveBeenCalled();
        });

        it.each(ACTIONS)('H8: reports other contents found by %s', async (action) => {
            const note = await setUpSavedNote('note.md');

            await writeFile(note.notePath, 'changed by hand');
            await note[action]().catch(() => undefined);

            expect(note.listener).toHaveBeenCalledTimes(1);
        });

        it.each(ACTIONS)('H8: reports a missing file found by %s', async (action) => {
            const note = await setUpSavedNote('note.md');

            await rm(note.notePath);
            await note[action]().catch(() => undefined);

            expect(note.listener).toHaveBeenCalledTimes(1);
        });

        it('is silent for a file that does not sync', async () => {
            const note = await setUpSavedNote('.trash/note.md');

            await note.read();

            expect(note.listener).not.toHaveBeenCalled();
        });
    });

    describe('renderMetrics', () => {
        it('counts by source, without file paths', async () => {
            const { store, execution } = await setUp({ 'private.md': OLD });
            const mcp = store.createFileManagerForSource('mcp');
            const telegram = store.createFileManagerForSource('telegram');
            const replaceWith = (content: Uint8Array) => telegram.write({
                writes: [
                    {
                        operation: 'replace',
                        path: 'private.md',
                        content,
                        expectedHash: OLD_HASH,
                    },
                ],
                execution,
            });

            await mcp.read({
                path: 'private.md',
                maxBytes: MAX_FILE_BYTES,
                execution,
            });
            await replaceWith(OLD);
            await replaceWith(NEW);
            const lateReplacing = replaceWith(NEW);

            await expect(lateReplacing).rejects.toMatchObject({ code: 'conflict' });
            const metrics = await store.renderMetrics();
            const lines = metrics.split('\n');
            const expectedLines = expect.arrayContaining([
                '# TYPE obsidian_vault_store_reads_total counter',
                'obsidian_vault_store_reads_total{source="mcp",from="disk"} 1',
                'obsidian_vault_store_read_bytes_total{source="mcp",from="disk"} 4',
                'obsidian_vault_store_writes_total{source="telegram",operation="replace"} 1',
                'obsidian_vault_store_written_bytes_total{source="telegram"} 4',
                'obsidian_vault_store_unchanged_writes_total{source="telegram"} 1',
                'obsidian_vault_store_conflicts_total{source="telegram"} 1',
            ]);

            expect(lines).toEqual(expectedLines);
            expect(metrics).not.toContain('private');
        });
    });
});
