import { access } from 'node:fs/promises';

import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { hashContent } from 'senaev-utils/src/files/contentHash';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';
import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';
import { checkDisk } from '../sync-server/checkDisk';
import type { DiskDifference } from '../sync-server/findDiskDifferences';

import { VaultStore } from './VaultStore';
import type { VaultFileManager, VaultWrite } from './VaultFileManager';
import { ServerIndex } from './ServerIndex';

const mocks = vi.hoisted(() => {
    return {
        info: vi.fn(),
        warn: vi.fn(),
    };
});

vi.mock('../logger', () => {
    return { logger: mocks };
});

const OLD_HASH = hashContent('old');
const NEW_CONTENT = Buffer.from('new text');
const NEW_HASH = hashContent('new text');

describe('the index after a write of the store', () => {
    let vault: TestVault;
    let index: ServerIndex;
    let store: VaultStore;
    let files: VaultFileManager;

    const execution = createCommandExecution();

    function write(vaultWrite: VaultWrite): Promise<void> {
        return files.write({
            writes: [vaultWrite],
            execution,
        });
    }

    function check(): Promise<DiskDifference[]> {
        return checkDisk({
            index,
            store,
            execution,
        });
    }

    function getEntryName(path: RelativePath): string | undefined {
        const entry = index.getRow(path)?.entry;

        if (entry?.type === 'file') {
            return entry.hash;
        }

        return entry?.type;
    }

    beforeEach(async () => {
        vault = await createTestVault({ 'note.md': 'old' });
        index = new ServerIndex(':memory:');
        store = new VaultStore({
            root: vault.root,
            index,
        });
        files = store.createFileManagerForSource('mcp');
        await check();
        mocks.info.mockClear();
    });

    afterEach(async () => {
        index.close();
        await vault.remove();
    });

    it.each<{ name: string; vaultWrite: VaultWrite; expected: Record<RelativePath, string> }>([
        {
            name: 'a new file with its new folders',
            vaultWrite: {
                operation: 'create',
                path: 'a/b/new.md',
                content: NEW_CONTENT,
            },
            expected: {
                a: 'folder',
                'a/b': 'folder',
                'a/b/new.md': NEW_HASH,
            },
        },
        {
            name: 'a changed file',
            vaultWrite: {
                operation: 'replace',
                path: 'note.md',
                content: NEW_CONTENT,
                expectedHash: OLD_HASH,
            },
            expected: { 'note.md': NEW_HASH },
        },
        {
            name: 'a deleted file',
            vaultWrite: {
                operation: 'remove',
                path: 'note.md',
                expectedHash: OLD_HASH,
            },
            expected: { 'note.md': 'deleted' },
        },
        {
            name: 'a moved file',
            vaultWrite: {
                operation: 'move',
                path: 'note.md',
                newPath: 'a/moved.md',
                expectedHash: OLD_HASH,
            },
            expected: {
                a: 'folder',
                'a/moved.md': OLD_HASH,
                'note.md': 'deleted',
            },
        },
    ])('has $name at once, so the next check finds no difference', async ({ vaultWrite, expected }) => {
        const before = index.getLastChange();

        await write(vaultWrite);

        const after = index.getLastChange();
        const { changes } = index.getChanges(before);
        const names: Record<RelativePath, string | undefined> = {};

        for (const { path } of changes) {
            names[path] = getEntryName(path);
        }

        const logs = mocks.info.mock.calls.map(([
            {
                source, path, version,
            },
        ]) => {
            return {
                source,
                path,
                version,
            };
        });
        const expectedLogs = changes.map(({ path, version }) => {
            return {
                source: 'mcp',
                path,
                version,
            };
        });

        expect(names).toEqual(expected);
        expect(logs).toEqual(expectedLogs);

        await check();

        const afterCheck = index.getLastChange();

        expect(afterCheck).toEqual(after);
    });

    it('does not change for a write without changes', async () => {
        const before = index.getLastChange();

        await write({
            operation: 'replace',
            path: 'note.md',
            content: Buffer.from('old'),
            expectedHash: OLD_HASH,
        });

        const after = index.getLastChange();

        expect(after).toEqual(before);
    });

    it('does not get a file that is not synced', async () => {
        const before = index.getLastChange();

        await write({
            operation: 'create',
            path: '.trash/new.md',
            content: NEW_CONTENT,
        });

        const after = index.getLastChange();

        expect(after).toEqual(before);
    });

    it('has a new folder with its parents at once, and its deletion', async () => {
        const folder = {
            path: 'a/b',
            execution,
        };

        await files.createFolder(folder);

        const created = [
            getEntryName('a'),
            getEntryName('a/b'),
        ];
        const afterCreate = index.getLastChange();

        await check();

        const afterCreateCheck = index.getLastChange();

        await files.deleteFolder(folder);

        const deleted = [
            getEntryName('a'),
            getEntryName('a/b'),
        ];
        const afterDelete = index.getLastChange();

        await check();

        const afterDeleteCheck = index.getLastChange();

        expect(created).toEqual([
            'folder',
            'folder',
        ]);
        expect(afterCreateCheck).toEqual(afterCreate);
        expect(deleted).toEqual([
            'folder',
            'deleted',
        ]);
        expect(afterDeleteCheck).toEqual(afterDelete);
    });

    it('keeps a folder with a file that is not synced', async () => {
        await write({
            operation: 'create',
            path: 'a/.hidden',
            content: NEW_CONTENT,
        });
        await check();

        const before = index.getLastChange();
        const deleting = files.deleteFolder({
            path: 'a',
            execution,
        });

        await expect(deleting).rejects.toMatchObject({ code: 'conflict' });

        const after = index.getLastChange();

        expect(after).toEqual(before);
    });

    it('does not take an existing file for a new folder', async () => {
        const before = index.getLastChange();
        const creating = files.createFolder({
            path: 'note.md',
            execution,
        });

        await expect(creating).rejects.toMatchObject({ code: 'already_exists' });

        const after = index.getLastChange();

        expect(after).toEqual(before);
    });

    it('has a deletion before the file is removed', async () => {
        const saveChanges = vi.spyOn(index, 'saveChanges').mockImplementation(() => {
            throw new Error('Broken index');
        });
        const removing = write({
            operation: 'remove',
            path: 'note.md',
            expectedHash: OLD_HASH,
        });

        await expect(removing).rejects.toThrow('Broken index');

        const notePath = vault.path('note.md');
        const accessing = access(notePath);

        await expect(accessing).resolves.toBeUndefined();
        saveChanges.mockRestore();
    });
});
