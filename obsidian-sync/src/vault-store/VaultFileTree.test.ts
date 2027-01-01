import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';
import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { ServerIndex, type ServerIndexEntry } from '../sync-server/ServerIndex';

import { VaultFileTree } from './VaultFileTree';

const TIME = new Date('2026-01-02T03:04:05Z');
const FOLDER: ServerIndexEntry = { type: 'folder' };
const FILE: ServerIndexEntry = {
    type: 'file',
    hash: 'a'.repeat(64),
    size: 5,
    createdAt: 0,
    modifiedAt: TIME.getTime(),
};

describe('VaultFileTree', () => {
    let index: ServerIndex;
    let tree: VaultFileTree;

    function save(path: RelativePath, entry: ServerIndexEntry): void {
        index.saveChanges([
            {
                path,
                entry,
            },
        ]);
    }

    beforeEach(() => {
        index = new ServerIndex(':memory:');
        tree = new VaultFileTree(index);
        save('a', FOLDER);
        save('a/inner', FOLDER);
        save('a/inner/deep.md', FILE);
        save('a/note.md', FILE);
        save('a b.md', FILE);
        save('deleted.md', { type: 'deleted' });
    });

    afterEach(() => index.close());

    it.each([
        {
            folder: '',
            expected: [
                {
                    path: 'a',
                    type: 'folder',
                },
                {
                    path: 'a b.md',
                    type: 'file',
                },
            ],
        },
        {
            folder: 'a',
            expected: [
                {
                    path: 'a/inner',
                    type: 'folder',
                },
                {
                    path: 'a/note.md',
                    type: 'file',
                },
            ],
        },
    ])('lists only what is directly in the folder "$folder"', ({ folder, expected }) => {
        const entries = tree.listFolder(folder);

        expect(entries).toEqual(expected);
    });

    it.each([
        {
            folder: '',
            expectedFolders: [
                'a',
                'a/inner',
            ],
            expectedFiles: [
                'a b.md',
                'a/inner/deep.md',
                'a/note.md',
            ],
        },
        {
            folder: 'a',
            expectedFolders: ['a/inner'],
            expectedFiles: [
                'a/inner/deep.md',
                'a/note.md',
            ],
        },
    ])('lists everything below the folder "$folder"', ({
        folder, expectedFolders, expectedFiles,
    }) => {
        const { files, folders } = tree.list(folder, {});
        const paths = files.map(({ path }) => path);

        expect(folders).toEqual(expectedFolders);
        expect(paths).toEqual(expectedFiles);
    });

    it('skips an excluded folder with everything below it, and an excluded file', () => {
        const list = tree.list('', {
            includeFolder: (path) => path !== 'a/inner',
            includeFile: (path) => path !== 'a b.md',
        });

        expect(list).toEqual({
            files: [
                {
                    path: 'a/note.md',
                    size: 5,
                    modifiedAt: TIME,
                },
            ],
            folders: ['a'],
        });
    });

    it('knows the size and the time of a file, but not of a folder or a deleted file', () => {
        const fileStats = tree.getFileStats('a/note.md');
        const folderStats = tree.getFileStats('a');
        const deletedStats = tree.getFileStats('deleted.md');

        expect(fileStats).toEqual({
            size: 5,
            modifiedAt: TIME,
        });
        expect(folderStats).toBeNull();
        expect(deletedStats).toBeNull();
    });

    it('reads the index again only after a change', () => {
        const getAllRows = vi.spyOn(index, 'getAllRows');

        tree.listFolder('a');
        tree.listFolder('a/inner');
        expect(getAllRows).toHaveBeenCalledTimes(1);

        save('a/inner/deep.md', { type: 'deleted' });
        const entriesAfterDeletion = tree.listFolder('a/inner');

        index.forgetLostPaths(['a/note.md']);
        const entriesAfterLoss = tree.listFolder('a');

        expect(entriesAfterDeletion).toEqual([]);
        expect(entriesAfterLoss).toEqual([
            {
                path: 'a/inner',
                type: 'folder',
            },
        ]);
    });
});
