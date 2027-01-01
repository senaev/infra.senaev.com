import {
    mkdir, rm, utimes, writeFile,
} from 'node:fs/promises';

import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { hashContent } from 'senaev-utils/src/files/contentHash';
import { MAX_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';
import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { VaultStore } from '../vault-store/VaultStore';
import type { VaultWriteOperation } from '../vault-store/vaultStoreMetrics';
import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';
import { ServerIndex } from '../vault-store/ServerIndex';

import { checkDisk } from './checkDisk';
import type { DiskDifference } from './findDiskDifferences';

vi.mock('../logger', () => {
    return {
        logger: {
            info: vi.fn(),
            warn: vi.fn(),
        },
    };
});

const TIME = new Date('2026-01-02T03:04:05Z');

describe('checkDisk', () => {
    let vault: TestVault;
    let index: ServerIndex;

    function createStore(): VaultStore {
        return new VaultStore({
            root: vault.root,
            index,
        });
    }

    function check(store = createStore()): Promise<DiskDifference[]> {
        return checkDisk({
            index,
            store,
            execution: createCommandExecution(),
        });
    }

    async function writeNote(text: string, modifiedAt: Date): Promise<void> {
        const notePath = vault.path('note.md');

        await writeFile(notePath, text);
        await utimes(notePath, modifiedAt, modifiedAt);
    }

    function getEntryNames(): Record<RelativePath, string> {
        const { changes } = index.getChanges(null);
        const names: Record<RelativePath, string> = {};

        for (const { path, entry } of changes) {
            names[path] = entry.type === 'file' ? entry.hash : entry.type;
        }

        return names;
    }

    beforeEach(async () => {
        vault = await createTestVault({
            'folder/other.md': 'other',
            '.obsidian/app.json': '{}',
            '.obsidian/workspace.json': '{}',
            '.trash/old.md': 'old',
        });
        index = new ServerIndex(':memory:');
        await writeNote('one', TIME);

        const emptyFolder = vault.path('empty');

        await mkdir(emptyFolder);
        await check();
    });

    afterEach(async () => {
        index.close();
        await vault.remove();
    });

    it('H13: adds every synced file and folder to an empty index', () => {
        const names = getEntryNames();

        expect(names).toEqual({
            '.obsidian': 'folder',
            '.obsidian/app.json': hashContent('{}'),
            empty: 'folder',
            folder: 'folder',
            'folder/other.md': hashContent('other'),
            'note.md': hashContent('one'),
        });
    });

    it('H5: finds other contents with the same size and time', async () => {
        await writeNote('two', TIME);

        const differences = await check();
        const differentPaths = differences.map(({ path }) => path);
        const names = getEntryNames();
        const newHash = hashContent('two');

        expect(differentPaths).toEqual(['note.md']);
        expect(names['note.md']).toBe(newHash);
    });

    it('removes a file with a difference from the memory', async () => {
        const store = createStore();
        const files = store.createFileManagerForSource('sync');
        const read = () => files.readText({
            path: 'note.md',
            maxBytes: MAX_FILE_BYTES,
            execution: createCommandExecution(),
        });

        await read();
        await writeNote('two', TIME);
        const textBeforeCheck = await read();

        await check(store);
        const textAfterCheck = await read();

        expect(textBeforeCheck).toBe('one');
        expect(textAfterCheck).toBe('two');
    });

    it('tells the listeners of the store about each difference after the files are unlocked', async () => {
        const store = createStore();
        const files = store.createFileManagerForSource('sync');
        const operations: Record<RelativePath, VaultWriteOperation> = {};
        const reads: Promise<unknown>[] = [];

        store.onChange(({ path, operation }) => {
            operations[path] = operation;

            if (operation !== 'remove') {
                const read = files.readText({
                    path,
                    maxBytes: MAX_FILE_BYTES,
                    execution: createCommandExecution(),
                });

                reads.push(read);
            }
        });

        const newPath = vault.path('new.md');
        const removedPath = vault.path('folder/other.md');

        await writeNote('two', TIME);
        await writeFile(newPath, 'new');
        await rm(removedPath);
        await check(store);

        const texts = await Promise.all(reads);
        const sortedTexts = texts.toSorted();

        expect(operations).toEqual({
            'folder/other.md': 'remove',
            'new.md': 'create',
            'note.md': 'replace',
        });
        expect(sortedTexts).toEqual([
            'new',
            'two',
        ]);
    });

    it('H2: forgets a missing file and takes a new state ID', async () => {
        const before = index.getLastChange();
        const notePath = vault.path('note.md');

        await rm(notePath);
        await check();

        const after = index.getLastChange();
        const names = getEntryNames();

        expect(names['note.md']).toBeUndefined();
        expect(after.stateId).not.toBe(before.stateId);
    });

    it('H7: changes nothing when a folder cannot be read', async () => {
        const store = createStore();
        const before = index.getAllRows();

        vi.spyOn(store.forDiskCheck, 'list').mockResolvedValue({
            files: [],
            folders: [],
            errors: [
                {
                    path: 'folder',
                    error: new Error('Broken disk'),
                },
            ],
        });

        const checking = check(store);

        await expect(checking).rejects.toThrow('Could not read the folder "folder"');

        const after = index.getAllRows();

        expect(after).toEqual(before);
    });

    it('H9: does not report a file that the service writes during the check', async () => {
        const store = createStore();
        const listDisk = store.forDiskCheck.list.bind(store.forDiskCheck);
        const before = index.getLastChange();
        const row = index.getRow('note.md');
        const notePath = vault.path('note.md');

        await rm(notePath);
        vi.spyOn(store.forDiskCheck, 'list').mockImplementationOnce(async (options) => {
            const result = await listDisk(options);

            await writeNote('one', TIME);

            return result;
        });
        await check(store);

        const after = index.getLastChange();
        const rowAfterCheck = index.getRow('note.md');

        expect(after).toEqual(before);
        expect(rowAfterCheck).toEqual(row);
    });
});
