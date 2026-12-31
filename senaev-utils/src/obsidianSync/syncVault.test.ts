import {
    describe, expect, it, vi,
} from 'vitest';

import { syncVault } from './syncVault';
import { createMemorySyncClient, type MemorySyncClient } from './test-utils/createMemorySyncClient.test-util';
import { createMemorySyncServer } from './test-utils/createMemorySyncServer.test-util';
import { doNothing, syncAfterChanges } from './test-utils/syncAfterChanges.test-util';

describe('syncVault', () => {
    it.each([
        {
            name: 'A1: does nothing without changes',
            changeMac: doNothing,
            changePhone: doNothing,
            contents: { 'note.md': 'X' },
            macActions: [],
            phoneActions: [],
        },
        {
            name: 'A2, A3: sends an edit to the other device',
            changeMac: (mac: MemorySyncClient) => mac.edit({
                path: 'note.md',
                text: 'Y',
                modifiedAt: 2,
            }),
            changePhone: doNothing,
            contents: { 'note.md': 'Y' },
            macActions: ['uploaded note.md'],
            phoneActions: ['downloaded note.md'],
        },
        {
            name: 'A4, A5, F2: sends a new file in new folders, the folders first',
            changeMac: (mac: MemorySyncClient) => mac.edit({
                path: 'a/b/new.png',
                text: 'new',
                modifiedAt: 2,
            }),
            changePhone: doNothing,
            contents: {
                'note.md': 'X',
                a: null,
                'a/b': null,
                'a/b/new.png': 'new',
            },
            macActions: [
                'uploaded a',
                'uploaded a/b',
                'uploaded a/b/new.png',
            ],
            phoneActions: [
                'downloaded a',
                'downloaded a/b',
                'downloaded a/b/new.png',
            ],
        },
        {
            name: 'A6, A7: deletes a file on the other device',
            changeMac: (mac: MemorySyncClient) => mac.remove('note.md'),
            changePhone: doNothing,
            contents: {},
            macActions: ['deleted_on_server note.md'],
            phoneActions: ['deleted_here note.md'],
        },
        {
            name: 'A8, A9: sends nothing for the same edit and the same new file on both sides',
            changeMac: (mac: MemorySyncClient) => {
                mac.edit({
                    path: 'note.md',
                    text: 'Y',
                    modifiedAt: 2,
                });
                mac.edit({
                    path: 'new.md',
                    text: 'new',
                    modifiedAt: 2,
                });
            },
            changePhone: (phone: MemorySyncClient) => {
                phone.edit({
                    path: 'note.md',
                    text: 'Y',
                    modifiedAt: 3,
                });
                phone.edit({
                    path: 'new.md',
                    text: 'new',
                    modifiedAt: 3,
                });
            },
            contents: {
                'note.md': 'Y',
                'new.md': 'new',
            },
            macActions: [
                'uploaded note.md',
                'uploaded new.md',
            ],
            phoneActions: [],
        },
        {
            name: 'A10: sends nothing for a deletion on both sides',
            changeMac: (mac: MemorySyncClient) => mac.remove('note.md'),
            changePhone: (phone: MemorySyncClient) => phone.remove('note.md'),
            contents: {},
            macActions: ['deleted_on_server note.md'],
            phoneActions: [],
        },
        {
            name: 'A12: sends nothing when only the modification time is new',
            changeMac: (mac: MemorySyncClient) => mac.edit({
                path: 'note.md',
                text: 'X',
                modifiedAt: 2,
            }),
            changePhone: doNothing,
            contents: { 'note.md': 'X' },
            macActions: [],
            phoneActions: [],
        },
        {
            name: 'A13: sends an empty file, not a deletion',
            changeMac: (mac: MemorySyncClient) => mac.edit({
                path: 'note.md',
                text: '',
                modifiedAt: 2,
            }),
            changePhone: doNothing,
            contents: { 'note.md': '' },
            macActions: ['uploaded note.md'],
            phoneActions: ['downloaded note.md'],
        },
        {
            name: 'F1, F5: creates an empty folder on the other device, and nothing when both have it',
            changeMac: (mac: MemorySyncClient) => {
                mac.createFolder('empty');
                mac.createFolder('both');
            },
            changePhone: (phone: MemorySyncClient) => phone.createFolder('both'),
            contents: {
                'note.md': 'X',
                empty: null,
                both: null,
            },
            macActions: [
                'uploaded empty',
                'uploaded both',
            ],
            phoneActions: ['downloaded empty'],
        },
        {
            name: 'replaces a file with a folder',
            changeMac: (mac: MemorySyncClient) => {
                mac.remove('note.md');
                mac.edit({
                    path: 'note.md/file.md',
                    text: 'new',
                    modifiedAt: 2,
                });
            },
            changePhone: doNothing,
            contents: {
                'note.md': null,
                'note.md/file.md': 'new',
            },
            macActions: [
                'uploaded note.md',
                'uploaded note.md/file.md',
            ],
            phoneActions: [
                'downloaded note.md',
                'downloaded note.md/file.md',
            ],
        },
    ])('$name', async ({
        changeMac, changePhone, contents, macActions, phoneActions,
    }) => {
        const result = await syncAfterChanges({
            prepare: (mac) => mac.edit({
                path: 'note.md',
                text: 'X',
                modifiedAt: 1,
            }),
            changeMac,
            changePhone,
        });

        expect(result).toMatchObject({
            macActions,
            phoneActions,
        });
        expect(result.contents).toEqual(contents);
    });

    it.each([
        {
            name: 'F1, F3: deletes a folder after everything in it',
            changeMac: (mac: MemorySyncClient) => mac.remove('a'),
            changePhone: doNothing,
            contents: {},
            macActions: [
                'deleted_on_server a/b/note.md',
                'deleted_on_server a/b',
                'deleted_on_server a',
            ],
            phoneActions: [
                'deleted_here a/b/note.md',
                'deleted_here a/b',
                'deleted_here a',
            ],
        },
        {
            name: 'F4: keeps a deleted folder with a new file from the other device',
            changeMac: (mac: MemorySyncClient) => mac.remove('a'),
            changePhone: (phone: MemorySyncClient) => phone.edit({
                path: 'a/b/new.md',
                text: 'new',
                modifiedAt: 2,
            }),
            contents: {
                a: null,
                'a/b': null,
                'a/b/new.md': 'new',
            },
            macActions: [
                'deleted_on_server a/b/note.md',
                'deleted_on_server a/b',
                'deleted_on_server a',
            ],
            phoneActions: [
                'uploaded a',
                'uploaded a/b',
                'uploaded a/b/new.md',
                'deleted_here a/b/note.md',
            ],
        },
        {
            name: 'F4: the same when the new file is on the server first',
            changeMac: (mac: MemorySyncClient) => mac.edit({
                path: 'a/b/new.md',
                text: 'new',
                modifiedAt: 2,
            }),
            changePhone: (phone: MemorySyncClient) => phone.remove('a'),
            contents: {
                a: null,
                'a/b': null,
                'a/b/new.md': 'new',
            },
            macActions: ['uploaded a/b/new.md'],
            phoneActions: [
                'downloaded a',
                'downloaded a/b',
                'downloaded a/b/new.md',
                'deleted_on_server a/b/note.md',
            ],
        },
        {
            name: 'replaces a folder with a file',
            changeMac: (mac: MemorySyncClient) => {
                mac.remove('a');
                mac.edit({
                    path: 'a',
                    text: 'file',
                    modifiedAt: 2,
                });
            },
            changePhone: doNothing,
            contents: { a: 'file' },
            macActions: [
                'deleted_on_server a/b/note.md',
                'deleted_on_server a/b',
                'uploaded a',
            ],
            phoneActions: [
                'deleted_here a/b/note.md',
                'deleted_here a/b',
                'downloaded a',
            ],
        },
    ])('$name', async ({
        changeMac, changePhone, contents, macActions, phoneActions,
    }) => {
        const result = await syncAfterChanges({
            prepare: (mac) => mac.edit({
                path: 'a/b/note.md',
                text: 'X',
                modifiedAt: 1,
            }),
            changeMac,
            changePhone,
        });

        expect(result).toMatchObject({
            macActions,
            phoneActions,
        });
        expect(result.contents).toEqual(contents);
    });

    it('A11: uploads a file that is created again after its deletion', async () => {
        const { server } = createMemorySyncServer();
        const {
            device, edit, remove, takeActions,
        } = createMemorySyncClient();

        edit({
            path: 'note.md',
            text: 'X',
            modifiedAt: 1,
        });
        await syncVault(device, server);
        remove('note.md');
        await syncVault(device, server);
        edit({
            path: 'note.md',
            text: 'X',
            modifiedAt: 2,
        });
        await syncVault(device, server);

        const actions = takeActions();

        expect(actions).toEqual([
            'uploaded note.md',
            'deleted_on_server note.md',
            'uploaded note.md',
        ]);
    });

    it('reports the files that are already the same in the first sync, and only once', async () => {
        const { server } = createMemorySyncServer();
        const mac = createMemorySyncClient();
        const phone = createMemorySyncClient();
        const onAction = vi.fn();
        const phoneDevice = {
            ...phone.device,
            onAction,
        };

        for (const { edit } of [
            mac,
            phone,
        ]) {
            edit({
                path: 'note.md',
                text: 'X',
                modifiedAt: 1,
            });
        }

        await syncVault(mac.device, server);
        await syncVault(phoneDevice, server);
        await syncVault(phoneDevice, server);

        expect(onAction.mock.calls).toEqual([
            [
                {
                    type: 'reading_files',
                    count: 1,
                },
            ],
            [
                {
                    type: 'already_same',
                    path: 'note.md',
                },
            ],
        ]);
    });

    it('reports how much is left to read and to sync', async () => {
        const { server } = createMemorySyncServer();
        const { device, edit } = createMemorySyncClient();
        const onProgress = vi.fn();

        for (const path of [
            'a.md',
            'b.md',
        ]) {
            edit({
                path,
                text: path,
                modifiedAt: 1,
            });
        }

        await syncVault({
            ...device,
            onProgress,
        }, server);

        const reported = onProgress.mock.calls.map(([{ step, remaining }]) => `${step} ${remaining}`);

        expect(reported).toEqual([
            'reading 2',
            'reading 1',
            'syncing 2',
            'syncing 1',
        ]);
    });

    it('downloads five files at once', async () => {
        const { server } = createMemorySyncServer();
        const mac = createMemorySyncClient();
        const phone = createMemorySyncClient();
        const activeCounts: number[] = [];
        let active = 0;

        for (let index = 0; index < 7; index += 1) {
            mac.edit({
                path: `folder/${index}.md`,
                text: `text ${index}`,
                modifiedAt: 1,
            });
        }

        await syncVault(mac.device, server);
        await syncVault(phone.device, {
            ...server,
            readContent: async (hash) => {
                active += 1;
                activeCounts.push(active);
                const content = await server.readContent(hash);

                active -= 1;

                return content;
            },
        });

        const macContents = mac.getContents();
        const phoneContents = phone.getContents();
        const maxActive = Math.max(...activeCounts);

        expect(maxActive).toBe(5);
        expect(phoneContents).toEqual(macContents);
    });

    it('reads only the files with another modification time', async () => {
        const { readPaths } = await syncAfterChanges({
            prepare: (mac) => {
                mac.edit({
                    path: 'changed.md',
                    text: 'X',
                    modifiedAt: 1,
                });
                mac.edit({
                    path: 'same.md',
                    text: 'X',
                    modifiedAt: 1,
                });
            },
            changeMac: (mac) => mac.edit({
                path: 'changed.md',
                text: 'Y',
                modifiedAt: 2,
            }),
            changePhone: doNothing,
        });

        expect(new Set(readPaths)).toEqual(new Set(['changed.md']));
    });

    it('E9: keeps a moved file at its old path until it is uploaded at the new one', async () => {
        const { server } = createMemorySyncServer();
        const mac = createMemorySyncClient();
        const phone = createMemorySyncClient();

        mac.edit({
            path: 'old/note.md',
            text: 'X',
            modifiedAt: 1,
        });
        mac.edit({
            path: 'other.md',
            text: 'other',
            modifiedAt: 1,
        });
        await syncVault(mac.device, server);
        await syncVault(phone.device, server);
        mac.takeActions();

        mac.remove('old');
        mac.remove('other.md');
        mac.edit({
            path: 'new/note.md',
            text: 'X',
            modifiedAt: 1,
        });
        await syncVault(mac.device, {
            ...server,
            write: (request) => request.path === 'new/note.md'
                ? Promise.reject(new Error('No connection'))
                : server.write(request),
        });
        await syncVault(phone.device, server);

        const failedActions = mac.takeActions();
        const contentsAfterFailure = phone.getContents();

        await syncVault(mac.device, server);
        await syncVault(phone.device, server);

        const repeatedActions = mac.takeActions();
        const contents = phone.getContents();

        expect(failedActions).toEqual([
            'uploaded new',
            'failed new/note.md',
            'deleted_on_server other.md',
        ]);
        expect(contentsAfterFailure).toEqual({
            old: null,
            'old/note.md': 'X',
            new: null,
        });
        expect(repeatedActions).toEqual([
            'uploaded new/note.md',
            'deleted_on_server old/note.md',
            'deleted_on_server old',
        ]);
        expect(contents).toEqual({
            new: null,
            'new/note.md': 'X',
        });
    });
});
