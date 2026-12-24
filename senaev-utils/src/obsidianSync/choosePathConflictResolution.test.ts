import {
    describe, expect, it,
} from 'vitest';

import { choosePathConflictResolution, type SyncItem } from './choosePathConflictResolution';

const OLDER: SyncItem = {
    type: 'file',
    modifiedAt: 1_000,
};
const NEWER: SyncItem = {
    type: 'file',
    modifiedAt: 2_000,
};
const FOLDER: SyncItem = { type: 'folder' };
const DELETED: SyncItem = { type: 'deleted' };

describe('choosePathConflictResolution', () => {
    it.each([
        {
            name: 'merges a note',
            path: 'a/note.md',
            local: NEWER,
            server: OLDER,
            expected: 'merge_markdown',
        },
        {
            name: 'merges settings',
            path: '.obsidian/app.json',
            local: NEWER,
            server: OLDER,
            expected: 'merge_settings',
        },
        {
            name: 'keeps the local version of a json file that is not a settings file',
            path: 'data/app.json',
            local: OLDER,
            server: NEWER,
            expected: 'keep_local',
        },
        {
            name: 'keeps the local version of any other file, also when the server has a newer one',
            path: 'image.png',
            local: OLDER,
            server: NEWER,
            expected: 'keep_local',
        },
        {
            name: 'takes the server change of a file deleted here',
            path: 'note.md',
            local: DELETED,
            server: OLDER,
            expected: 'take_server',
        },
        {
            name: 'keeps the local change of a file deleted on the server',
            path: 'note.md',
            local: OLDER,
            server: DELETED,
            expected: 'keep_local',
        },
        {
            name: 'renames the local file where the server has a folder',
            path: 'name',
            local: NEWER,
            server: FOLDER,
            expected: 'rename_local_file',
        },
        {
            name: 'renames the server file where this device has a folder',
            path: 'name',
            local: FOLDER,
            server: NEWER,
            expected: 'rename_server_file',
        },
    ])('$name', ({
        path, local, server, expected,
    }) => {
        const resolution = choosePathConflictResolution({
            path,
            local,
            server,
            isFirstSync: false,
        });

        expect(resolution).toBe(expected);
    });

    it.each([
        {
            path: 'note.md',
            whenLocalIsNewer: 'keep_local',
        },
        {
            path: 'image.png',
            whenLocalIsNewer: 'keep_local',
        },
        {
            path: '.obsidian/app.json',
            whenLocalIsNewer: 'merge_settings',
        },
    ])('takes a newer server version of $path in the first sync, and never an older one', ({ path, whenLocalIsNewer }) => {
        const withNewerServer = choosePathConflictResolution({
            path,
            local: OLDER,
            server: NEWER,
            isFirstSync: true,
        });
        const withNewerLocal = choosePathConflictResolution({
            path,
            local: NEWER,
            server: OLDER,
            isFirstSync: true,
        });

        expect(withNewerServer).toBe('take_server');
        expect(withNewerLocal).toBe(whenLocalIsNewer);
    });
});
