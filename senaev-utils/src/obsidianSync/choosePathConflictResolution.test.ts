import {
    describe, expect, it,
} from 'vitest';

import { choosePathConflictResolution, type ClientSyncItem } from './choosePathConflictResolution';

const OLDER: ClientSyncItem = {
    type: 'file',
    modifiedAt: 1_000,
};
const NEWER: ClientSyncItem = {
    type: 'file',
    modifiedAt: 2_000,
};
const FOLDER: ClientSyncItem = { type: 'folder' };
const DELETED: ClientSyncItem = { type: 'deleted' };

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
            expected: 'keep_local_version',
        },
        {
            name: 'keeps the local version of any other file, also when the server has a newer one',
            path: 'image.png',
            local: OLDER,
            server: NEWER,
            expected: 'keep_local_version',
        },
        {
            name: 'takes the server change of a file deleted here',
            path: 'note.md',
            local: DELETED,
            server: OLDER,
            expected: 'take_server_version',
        },
        {
            name: 'keeps the local change of a file deleted on the server',
            path: 'note.md',
            local: OLDER,
            server: DELETED,
            expected: 'keep_local_version',
        },
        {
            name: 'renames the local file where the server has a folder',
            path: 'name',
            local: NEWER,
            server: FOLDER,
            expected: 'keep_server_folder_and_rename_local_file',
        },
        {
            name: 'renames the server file where this device has a folder',
            path: 'name',
            local: FOLDER,
            server: NEWER,
            expected: 'keep_local_folder_and_rename_server_file',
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
            whenLocalIsNewer: 'keep_local_version',
        },
        {
            path: 'image.png',
            whenLocalIsNewer: 'keep_local_version',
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

        expect(withNewerServer).toBe('take_server_version');
        expect(withNewerLocal).toBe(whenLocalIsNewer);
    });
});
