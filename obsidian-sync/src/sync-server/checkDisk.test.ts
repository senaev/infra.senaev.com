import {
    mkdir, rm, utimes, writeFile,
} from 'node:fs/promises';

import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { hashContent } from 'senaev-utils/src/files/contentHash';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';
import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { VaultStore } from '../vault-store/VaultStore';
import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';

import { checkDisk, type DiskCheckType } from './checkDisk';
import type { DiskDifference } from './findDiskDifferences';
import { ServerIndex } from './ServerIndex';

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

    function createFiles() {
        return new VaultStore({
            root: vault.root,
            index,
        }).createFileManagerForSource('sync');
    }

    function check(type: DiskCheckType, files = createFiles()): Promise<DiskDifference[]> {
        return checkDisk({
            type,
            index,
            files,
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
        await check('full');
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

    it('H5: finds other contents with the same size and time only in a full check', async () => {
        await writeNote('two', TIME);
        await check('quick');

        const namesAfterQuickCheck = getEntryNames();

        await check('full');

        const namesAfterFullCheck = getEntryNames();
        const oldHash = hashContent('one');
        const newHash = hashContent('two');

        expect(namesAfterQuickCheck['note.md']).toBe(oldHash);
        expect(namesAfterFullCheck['note.md']).toBe(newHash);
    });

    it('reads only the changed files in a quick check', async () => {
        const files = createFiles();
        const readPart = vi.spyOn(files, 'readPart');
        const newTime = new Date('2026-01-02T03:04:06Z');

        await writeNote('two', newTime);

        const differences = await check('quick', files);
        const differentPaths = differences.map(({ path }) => path);
        const names = getEntryNames();
        const readPaths = readPart.mock.calls.map(([{ path }]) => path);
        const newHash = hashContent('two');

        expect(names['note.md']).toBe(newHash);
        expect(readPaths).toEqual(['note.md']);
        expect(differentPaths).toEqual(['note.md']);
    });

    it.each<{ type: DiskCheckType; expected: string | undefined; isNewState: boolean }>([
        {
            type: 'full',
            expected: undefined,
            isNewState: true,
        },
        {
            type: 'quick',
            expected: 'deleted',
            isNewState: false,
        },
    ])('H2, H14: takes a missing file as $expected in a $type check', async ({
        type, expected, isNewState,
    }) => {
        const before = index.getLastChange();
        const notePath = vault.path('note.md');

        await rm(notePath);
        await check(type);

        const after = index.getLastChange();
        const names = getEntryNames();

        expect(names['note.md']).toBe(expected);
        expect(after.stateId !== before.stateId).toBe(isNewState);
    });

    it('H7: changes nothing when a folder cannot be read', async () => {
        const files = createFiles();
        const before = index.getAllRows();

        vi.spyOn(files, 'listWithStats').mockResolvedValue({
            files: [],
            folders: [],
            errors: [
                {
                    path: 'folder',
                    error: new Error('Broken disk'),
                },
            ],
        });

        const checking = check('full', files);

        await expect(checking).rejects.toThrow('Could not read the folder "folder"');

        const after = index.getAllRows();

        expect(after).toEqual(before);
    });

    it('H9: does not report a file that the service writes during the check', async () => {
        const files = createFiles();
        const listWithStats = files.listWithStats.bind(files);
        const before = index.getLastChange();
        const row = index.getRow('note.md');
        const notePath = vault.path('note.md');

        await rm(notePath);
        vi.spyOn(files, 'listWithStats').mockImplementationOnce(async (options) => {
            const result = await listWithStats(options);

            await writeNote('one', TIME);

            return result;
        });
        await check('full', files);

        const after = index.getLastChange();
        const rowAfterCheck = index.getRow('note.md');

        expect(after).toEqual(before);
        expect(rowAfterCheck).toEqual(row);
    });
});
