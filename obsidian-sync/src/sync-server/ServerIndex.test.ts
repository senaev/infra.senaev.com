import {
    afterEach, beforeEach, describe, expect, it,
} from 'vitest';

import { ServerIndex, type ServerIndexEntry } from './ServerIndex';

const FILE: ServerIndexEntry = {
    type: 'file',
    hash: 'hash-1',
    size: 5,
    createdAt: 1,
    modifiedAt: 2,
};
const NEWER_FILE: ServerIndexEntry = {
    ...FILE,
    hash: 'hash-2',
    modifiedAt: 3,
};
const DELETED: ServerIndexEntry = {
    type: 'deleted',
    deletedHash: 'hash-1',
};

describe('ServerIndex', () => {
    let index: ServerIndex;

    beforeEach(() => {
        index = new ServerIndex(':memory:');
    });

    afterEach(() => {
        index.close();
    });

    it('starts empty, with its own state ID', () => {
        const otherIndex = new ServerIndex(':memory:');
        const { stateId, version } = index.getLastChange();
        const other = otherIndex.getLastChange();
        const rows = index.getAllRows();

        otherIndex.close();

        expect(version).toBe(0);
        expect(rows).toEqual([]);
        expect(stateId).not.toBe(other.stateId);
    });

    it('keeps only the last change of each path, with a growing version', () => {
        index.saveChanges([
            {
                path: 'b.md',
                entry: FILE,
            },
            {
                path: 'a',
                entry: { type: 'folder' },
            },
        ]);
        index.saveChanges([
            {
                path: 'b.md',
                entry: NEWER_FILE,
            },
        ]);

        const rows = index.getAllRows();
        const row = index.getRow('b.md');
        const missingRow = index.getRow('missing.md');

        expect(rows).toEqual([
            {
                path: 'a',
                version: 2,
                entry: { type: 'folder' },
                isLost: false,
            },
            {
                path: 'b.md',
                version: 3,
                entry: NEWER_FILE,
                isLost: false,
            },
        ]);
        expect(row).toEqual(rows[1]);
        expect(missingRow).toBeUndefined();
    });

    it('gives a device only what it needs: the changes after its version, or every path in another state', () => {
        index.saveChanges([
            {
                path: 'a.md',
                entry: FILE,
            },
            {
                path: 'b.md',
                entry: FILE,
            },
            {
                path: 'a.md',
                entry: DELETED,
            },
        ]);

        const { stateId } = index.getLastChange();
        const news = index.getChanges({
            stateId,
            version: 2,
        });
        const nothing = index.getChanges({
            stateId,
            version: 3,
        });
        const firstSync = index.getChanges(null);
        const otherState = index.getChanges({
            stateId: 'another',
            version: 3,
        });

        expect(news).toEqual({
            lastChange: {
                stateId,
                version: 3,
            },
            changes: [
                {
                    path: 'a.md',
                    version: 3,
                    entry: { type: 'deleted' },
                },
            ],
        });
        expect(nothing.changes).toEqual([]);
        expect(firstSync.changes).toEqual([
            {
                path: 'b.md',
                version: 2,
                entry: {
                    type: 'file',
                    hash: 'hash-1',
                    createdAt: 1,
                    modifiedAt: 2,
                },
            },
            ...news.changes,
        ]);
        expect(otherState).toEqual(firstSync);
    });

    it('hides lost paths from the devices in a new state, until they are saved again', () => {
        index.saveChanges([
            {
                path: 'a.md',
                entry: FILE,
            },
            {
                path: 'b.md',
                entry: FILE,
            },
        ]);

        const before = index.getLastChange();

        index.markAsLost(['a.md']);

        const lostRow = index.getRow('a.md');
        const afterLoss = index.getChanges(before);
        const pathsAfterLoss = afterLoss.changes.map(({ path }) => path);

        index.saveChanges([
            {
                path: 'a.md',
                entry: FILE,
            },
        ]);

        const savedRow = index.getRow('a.md');
        const { stateId, version } = index.getLastChange();

        expect(lostRow?.isLost).toBe(true);
        expect(pathsAfterLoss).toEqual(['b.md']);
        expect(afterLoss.lastChange.stateId).not.toBe(before.stateId);
        expect(savedRow).toEqual({
            path: 'a.md',
            version: 3,
            entry: FILE,
            isLost: false,
        });
        expect(version).toBe(3);
        expect(stateId).toBe(afterLoss.lastChange.stateId);
    });

    it('saves nothing when one of the changes fails', () => {
        const circular = {
            ...FILE,
            self: {},
        };

        circular.self = circular;

        const save = () => index.saveChanges([
            {
                path: 'a.md',
                entry: FILE,
            },
            {
                path: 'b.md',
                entry: circular,
            },
        ]);

        expect(save).toThrow('circular');

        const rows = index.getAllRows();
        const { version } = index.getLastChange();

        expect(rows).toEqual([]);
        expect(version).toBe(0);
    });
});
