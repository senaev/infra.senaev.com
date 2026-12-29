import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';
import type { UnixTimeMs } from 'senaev-utils/src/types/Time/UnixTimeMs';
import type { Sha256Hash } from 'senaev-utils/src/utils/crypto/sha256/Sha256Hash';
import { getObjectEntries } from 'senaev-utils/src/utils/Object/getObjectEntries/getObjectEntries';
import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { logger } from '../logger';

import { acceptDiskDifferences, type MissingFileMeaning } from './acceptDiskDifferences';
import { findDiskDifferences } from './findDiskDifferences';
import { type ServerDiskEntry, ServerIndex } from './ServerIndex';

vi.mock('../logger', () => {
    return {
        logger: {
            info: vi.fn(),
            warn: vi.fn(),
        },
    };
});

const FOLDER: ServerDiskEntry = { type: 'folder' };

function createFile(hash: Sha256Hash, modifiedAt: UnixTimeMs = 0): ServerDiskEntry {
    return {
        type: 'file',
        hash,
        size: 5,
        createdAt: 0,
        modifiedAt,
    };
}

describe('the comparison of the disk with the index', () => {
    let index: ServerIndex;

    function check(disk: Record<RelativePath, ServerDiskEntry>, missingFileMeaning: MissingFileMeaning = 'lost') {
        const { stateId, version } = index.getLastChange();
        const indexRows = index.getAllRows();
        const diskEntries = getObjectEntries(disk);

        vi.clearAllMocks();
        acceptDiskDifferences({
            index,
            differences: findDiskDifferences({
                indexRows,
                diskEntries: new Map(diskEntries),
            }),
            missingFileMeaning,
        });

        const { lastChange, changes } = index.getChanges(null);
        const infoCalls = vi.mocked(logger.info).mock.calls as unknown[][];
        const warnCalls = vi.mocked(logger.warn).mock.calls as unknown[][];
        const entries: Record<RelativePath, string> = {};

        for (const { path, entry } of changes) {
            entries[path] = entry.type === 'file' ? entry.hash : entry.type;
        }

        return {
            isNewState: lastChange.stateId !== stateId,
            newVersions: lastChange.version - version,
            entries,
            logs: [
                ...infoCalls,
                ...warnCalls,
            ],
        };
    }

    beforeEach(() => {
        index = new ServerIndex(':memory:');
        check({
            folder: FOLDER,
            'folder/a.md': createFile('a'),
            'b.md': createFile('b'),
        });
    });

    afterEach(() => {
        index.close();
    });

    it('H1: does nothing without a difference', () => {
        const result = check({
            folder: FOLDER,
            'folder/a.md': createFile('a'),
            'b.md': createFile('b'),
        });

        expect(result).toEqual({
            isNewState: false,
            newVersions: 0,
            entries: {
                folder: 'folder',
                'folder/a.md': 'a',
                'b.md': 'b',
            },
            logs: [],
        });
    });

    it('H2: forgets a lost file, takes a new state ID and reports the loss once', () => {
        const disk = {
            folder: FOLDER,
            'folder/a.md': createFile('a'),
        };
        const {
            isNewState, entries, logs,
        } = check(disk);
        const nextCheck = check(disk);

        expect(isNewState).toBe(true);
        expect(entries).toEqual({
            folder: 'folder',
            'folder/a.md': 'a',
        });
        expect(logs).toEqual([
            [
                {
                    path: 'b.md',
                    expected: {
                        type: 'file',
                        hash: 'b',
                        size: 5,
                        modifiedAt: '1970-01-01T00:00:00.000Z',
                    },
                    actual: null,
                },
                '⚠️ Lost from the disk, the devices must send it again',
            ],
            [
                {
                    stateId: index.getLastChange().stateId,
                    lostPathsCount: 1,
                },
                '⚠️ New state ID after a loss, the devices compare all files',
            ],
        ]);
        expect(nextCheck.isNewState).toBe(false);
        expect(nextCheck.logs).toEqual([]);
    });

    it('H3: forgets everything when the disk is empty', () => {
        const { isNewState, entries } = check({});

        expect(isNewState).toBe(true);
        expect(entries).toEqual({});
    });

    it('H4–H6: accepts a changed and a new file', () => {
        const {
            isNewState, newVersions, entries, logs,
        } = check({
            folder: FOLDER,
            'folder/a.md': createFile('changed'),
            'b.md': createFile('b'),
            'new.md': createFile('new'),
        });

        expect(isNewState).toBe(false);
        expect(newVersions).toBe(2);
        expect(entries).toEqual({
            folder: 'folder',
            'folder/a.md': 'changed',
            'b.md': 'b',
            'new.md': 'new',
        });
        expect(logs).toMatchObject([
            [
                {
                    path: 'folder/a.md',
                    expected: { hash: 'a' },
                    actual: { hash: 'changed' },
                },
                '✏️ Changed on the disk',
            ],
            [
                {
                    path: 'new.md',
                    expected: null,
                    actual: { hash: 'new' },
                },
                '🆕 New on the disk',
            ],
        ]);
    });

    it('accepts a new modification time of the same contents, and a folder instead of a file', () => {
        const { newVersions, entries } = check({
            folder: FOLDER,
            'folder/a.md': createFile('a', 1),
            'b.md': FOLDER,
        });

        expect(newVersions).toBe(2);
        expect(entries).toEqual({
            folder: 'folder',
            'folder/a.md': 'a',
            'b.md': 'folder',
        });
    });

    it('H11, H12, H14: saves a deletion by `ob`, and accepts the same file when it is back', () => {
        const deletion = check({
            folder: FOLDER,
            'folder/a.md': createFile('a'),
        }, 'deleted');
        const restoration = check({
            folder: FOLDER,
            'folder/a.md': createFile('a'),
            'b.md': createFile('b'),
        });

        expect(deletion.isNewState).toBe(false);
        expect(deletion.entries['b.md']).toBe('deleted');
        expect(deletion.logs).toMatchObject([
            [
                { path: 'b.md' },
                '🗑️ Deleted on the disk',
            ],
        ]);
        expect(restoration.isNewState).toBe(false);
        expect(restoration.entries['b.md']).toBe('b');
    });
});
