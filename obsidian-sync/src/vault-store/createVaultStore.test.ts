import {
    readdir, readFile, symlink, writeFile,
} from 'node:fs/promises';

import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { MAX_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';
import {
    afterEach, describe, expect, it, vi,
} from 'vitest';

import { hashBytes } from '../vault-tools/access/vaultFiles';
import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';

import { createVaultStore, type VaultChange } from './createVaultStore';

vi.mock('../logger', () => {
    return { logger: { error: vi.fn() } };
});

const OLD = Buffer.from('old\n');
const NEW = Buffer.from('new\n');
const OLD_HASH = hashBytes(OLD);
const NEW_HASH = hashBytes(NEW);

let vault: TestVault;

async function setUp(initialFiles: Record<string, string | Uint8Array>) {
    vault = await createTestVault(initialFiles);
    const store = createVaultStore(vault.config.root);
    const changes: VaultChange[] = [];
    const changedPaths: string[] = [];

    store.onChange((change) => {
        changes.push(change);
    });

    return {
        store,
        files: store.forSource('mcp'),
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

describe('createVaultStore', () => {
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

        it('sees a file that another program changed on the disk', async () => {
            const { files, execution } = await setUp({ 'note.md': OLD });
            const notePath = vault.path('note.md');
            const read = () => files.read({
                path: 'note.md',
                maxBytes: MAX_FILE_BYTES,
                execution,
            });

            await read();
            await writeFile(notePath, NEW);
            const result = await read();

            expect(result).toEqual(NEW);
        });
    });

    describe('create', () => {
        it('creates the file with its folders and reports the change', async () => {
            const {
                files, execution, changes, changedPaths,
            } = await setUp({});

            await files.create({
                path: 'a/b/note.md',
                content: NEW,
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

            const creating = files.create({
                path: 'note.md',
                content: NEW,
                execution,
            });

            await expect(creating).rejects.toMatchObject({ code: 'already_exists' });
            const text = await textOf('note.md');

            expect(text).toBe('old\n');
            expect(changes).toEqual([]);
        });
    });

    describe('replace', () => {
        it('replaces the expected version and leaves no temporary file', async () => {
            const {
                files, execution, changes,
            } = await setUp({ 'note.md': OLD });

            await files.replace({
                path: 'note.md',
                content: NEW,
                expectedHash: OLD_HASH,
                execution,
            });
            const text = await textOf('note.md');
            const names = await readdir(vault.config.root);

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

            const replacing = files.replace({
                path: 'note.md',
                content: Buffer.from('mine\n'),
                expectedHash: OLD_HASH,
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

            await files.replace({
                path: 'note.md',
                content: OLD,
                expectedHash: OLD_HASH,
                execution,
            });

            expect(changes).toEqual([]);
            expect(changedPaths).toEqual([]);
        });

        it('does not create a missing file', async () => {
            const { files, execution } = await setUp({});

            const replacing = files.replace({
                path: 'note.md',
                content: NEW,
                expectedHash: OLD_HASH,
                execution,
            });

            await expect(replacing).rejects.toMatchObject({ code: 'not_found' });
            const names = await readdir(vault.config.root);

            expect(names).toEqual([]);
        });

        it('writes nothing for a cancelled command', async () => {
            const { files } = await setUp({ 'note.md': OLD });
            const signal = AbortSignal.abort();

            const replacing = files.replace({
                path: 'note.md',
                content: NEW,
                expectedHash: OLD_HASH,
                execution: createCommandExecution({ signal }),
            });

            await expect(replacing).rejects.toMatchObject({ name: 'AbortError' });
            const text = await textOf('note.md');

            expect(text).toBe('old\n');
        });
    });

    describe('remove', () => {
        it('removes the expected version', async () => {
            const {
                files, execution, changes,
            } = await setUp({ 'note.md': OLD });

            await files.remove({
                path: 'note.md',
                expectedHash: OLD_HASH,
                execution,
            });
            const names = await readdir(vault.config.root);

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

            const removing = files.remove({
                path: 'note.md',
                expectedHash: OLD_HASH,
                execution,
            });

            await expect(removing).rejects.toMatchObject({ code: 'conflict' });
            const text = await textOf('note.md');

            expect(text).toBe('new\n');
        });
    });

    describe('move', () => {
        it('moves the file to a new folder and reports both paths', async () => {
            const {
                files, execution, changes,
            } = await setUp({ 'note.md': OLD });

            await files.move({
                path: 'note.md',
                newPath: 'folder/moved.md',
                expectedHash: OLD_HASH,
                execution,
            });
            const text = await textOf('folder/moved.md');
            const names = await readdir(vault.config.root);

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

            const moving = files.move({
                path: 'note.md',
                newPath: 'taken.md',
                expectedHash,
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

    describe('withExclusiveWrites', () => {
        it('lets the same command write the reserved files and refuses another one', async () => {
            const { files, execution } = await setUp({ 'note.md': OLD });
            const target = {
                path: 'note.md',
                content: NEW,
                expectedHash: OLD_HASH,
            };

            await files.withExclusiveWrites({
                paths: ['note.md'],
                execution,
                run: async () => {
                    const otherReplacing = files.replace({
                        ...target,
                        execution: createCommandExecution(),
                    });

                    await expect(otherReplacing).rejects.toMatchObject({ code: 'conflict' });
                    await files.replace({
                        ...target,
                        execution,
                    });
                },
            });
            const text = await textOf('note.md');

            expect(text).toBe('new\n');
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
                files: ['a/note.md'],
                errors: [],
            });
        });

        it.each([
            {
                name: 'a folder behind a symbolic link',
                folder: 'link/inner',
                code: 'forbidden_path',
            },
            {
                name: 'a missing folder',
                folder: 'missing',
                code: 'not_found',
            },
            {
                name: 'a file',
                folder: 'target/inner/note.md',
                code: 'not_found',
            },
        ])('refuses $name', async ({ folder, code }) => {
            const { files, execution } = await setUp({ 'target/inner/note.md': OLD });
            const targetPath = vault.path('target');
            const linkPath = vault.path('link');

            await symlink(targetPath, linkPath);
            const listing = files.list({
                folder,
                filters: {
                    includeFolder: () => true,
                    includeFile: () => true,
                },
                execution,
            });

            await expect(listing).rejects.toMatchObject({ code });
        });
    });

    describe('onChange', () => {
        it('finishes the write and calls the other listeners when one fails', async () => {
            const {
                store, files, execution,
            } = await setUp({});
            const listener = vi.fn();

            store.onChange(() => {
                throw new Error('broken listener');
            });
            store.onChange(listener);
            await files.create({
                path: 'note.md',
                content: NEW,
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
            await files.create({
                path: 'note.md',
                content: NEW,
                execution,
            });

            expect(listener).not.toHaveBeenCalled();
        });
    });

    describe('renderMetrics', () => {
        it('counts by source, without file paths', async () => {
            const { store, execution } = await setUp({ 'private.md': OLD });
            const mcp = store.forSource('mcp');
            const telegram = store.forSource('telegram');
            const target = {
                path: 'private.md',
                expectedHash: OLD_HASH,
                execution,
            };

            await mcp.read({
                path: 'private.md',
                maxBytes: MAX_FILE_BYTES,
                execution,
            });
            await telegram.replace({
                ...target,
                content: OLD,
            });
            await telegram.replace({
                ...target,
                content: NEW,
            });
            const lateReplacing = telegram.replace({
                ...target,
                content: NEW,
            });

            await expect(lateReplacing).rejects.toMatchObject({ code: 'conflict' });
            const metrics = await store.renderMetrics();
            const lines = metrics.split('\n');
            const expectedLines = expect.arrayContaining([
                '# TYPE obsidian_vault_store_reads_total counter',
                'obsidian_vault_store_reads_total{source="mcp"} 1',
                'obsidian_vault_store_read_bytes_total{source="mcp"} 4',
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
