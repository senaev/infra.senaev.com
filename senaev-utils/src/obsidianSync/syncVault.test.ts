import {
    describe, expect, it,
} from 'vitest';

import { syncVault } from './syncVault';
import { createMemorySyncDevice, type MemorySyncDevice } from './test-utils/createMemorySyncDevice.test-util';
import { createMemorySyncServer } from './test-utils/createMemorySyncServer.test-util';

/** Two devices that have synced `prepare`, and then each made its own change while offline. */
async function syncAfterChanges({
    prepare, changeMac, changePhone,
}: {
    prepare: (mac: MemorySyncDevice) => void;
    changeMac: (mac: MemorySyncDevice) => void;
    changePhone: (phone: MemorySyncDevice) => void;
}) {
    const { server } = createMemorySyncServer();
    const mac = createMemorySyncDevice();
    const phone = createMemorySyncDevice();
    const syncMac = () => syncVault(mac.device, server);
    const syncPhone = () => syncVault(phone.device, server);

    prepare(mac);
    await syncMac();
    await syncPhone();
    // Now the mac has also handled its own uploads.
    await syncMac();
    [
        mac,
        phone,
    ].forEach((device) => {
        device.takeActions();
        device.takeReadPaths();
    });

    changeMac(mac);
    changePhone(phone);
    await syncMac();
    await syncPhone();

    const macActions = mac.takeActions();
    const phoneActions = phone.takeActions();
    const readPaths = mac.takeReadPaths();

    await syncMac();
    mac.takeActions();
    mac.takeReadPaths();
    await syncMac();
    await syncPhone();

    // After each scenario both devices are equal, and one more sync does nothing.
    const contents = mac.getContents();
    const phoneContents = phone.getContents();
    const lateActions = [
        ...mac.takeActions(),
        ...phone.takeActions(),
    ];
    const lateReadPaths = mac.takeReadPaths();

    expect(contents).toEqual(phoneContents);
    expect(lateActions).toEqual([]);
    expect(lateReadPaths).toEqual([]);

    return {
        contents,
        macActions,
        phoneActions,
        readPaths,
    };
}

function doNothing(): void {
    // This device has no change.
}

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
            changeMac: (mac: MemorySyncDevice) => mac.edit('note.md', 'Y', 2),
            changePhone: doNothing,
            contents: { 'note.md': 'Y' },
            macActions: ['uploaded note.md'],
            phoneActions: ['downloaded note.md'],
        },
        {
            name: 'A4, A5, F2: sends a new file in new folders, the folders first',
            changeMac: (mac: MemorySyncDevice) => mac.edit('a/b/new.png', 'new', 2),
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
            changeMac: (mac: MemorySyncDevice) => mac.remove('note.md'),
            changePhone: doNothing,
            contents: {},
            macActions: ['deleted_on_server note.md'],
            phoneActions: ['deleted_here note.md'],
        },
        {
            name: 'A8, A9: sends nothing for the same edit and the same new file on both sides',
            changeMac: (mac: MemorySyncDevice) => {
                mac.edit('note.md', 'Y', 2);
                mac.edit('new.md', 'new', 2);
            },
            changePhone: (phone: MemorySyncDevice) => {
                phone.edit('note.md', 'Y', 3);
                phone.edit('new.md', 'new', 3);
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
            changeMac: (mac: MemorySyncDevice) => mac.remove('note.md'),
            changePhone: (phone: MemorySyncDevice) => phone.remove('note.md'),
            contents: {},
            macActions: ['deleted_on_server note.md'],
            phoneActions: [],
        },
        {
            name: 'A12: sends nothing when only the modification time is new',
            changeMac: (mac: MemorySyncDevice) => mac.edit('note.md', 'X', 2),
            changePhone: doNothing,
            contents: { 'note.md': 'X' },
            macActions: [],
            phoneActions: [],
        },
        {
            name: 'A13: sends an empty file, not a deletion',
            changeMac: (mac: MemorySyncDevice) => mac.edit('note.md', '', 2),
            changePhone: doNothing,
            contents: { 'note.md': '' },
            macActions: ['uploaded note.md'],
            phoneActions: ['downloaded note.md'],
        },
        {
            name: 'F1, F5: creates an empty folder on the other device, and nothing when both have it',
            changeMac: (mac: MemorySyncDevice) => {
                mac.createFolder('empty');
                mac.createFolder('both');
            },
            changePhone: (phone: MemorySyncDevice) => phone.createFolder('both'),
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
            changeMac: (mac: MemorySyncDevice) => {
                mac.remove('note.md');
                mac.edit('note.md/file.md', 'new', 2);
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
            prepare: (mac) => mac.edit('note.md', 'X', 1),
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
            changeMac: (mac: MemorySyncDevice) => mac.remove('a'),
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
            changeMac: (mac: MemorySyncDevice) => mac.remove('a'),
            changePhone: (phone: MemorySyncDevice) => phone.edit('a/b/new.md', 'new', 2),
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
            changeMac: (mac: MemorySyncDevice) => mac.edit('a/b/new.md', 'new', 2),
            changePhone: (phone: MemorySyncDevice) => phone.remove('a'),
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
            changeMac: (mac: MemorySyncDevice) => {
                mac.remove('a');
                mac.edit('a', 'file', 2);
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
            prepare: (mac) => mac.edit('a/b/note.md', 'X', 1),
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
        } = createMemorySyncDevice();

        edit('note.md', 'X', 1);
        await syncVault(device, server);
        remove('note.md');
        await syncVault(device, server);
        edit('note.md', 'X', 2);
        await syncVault(device, server);

        const actions = takeActions();

        expect(actions).toEqual([
            'uploaded note.md',
            'deleted_on_server note.md',
            'uploaded note.md',
        ]);
    });

    it('reads only the files with another modification time', async () => {
        const { readPaths } = await syncAfterChanges({
            prepare: (mac) => {
                mac.edit('changed.md', 'X', 1);
                mac.edit('same.md', 'X', 1);
            },
            changeMac: (mac) => mac.edit('changed.md', 'Y', 2),
            changePhone: doNothing,
        });

        expect(new Set(readPaths)).toEqual(new Set(['changed.md']));
    });

    it('changes nothing in a conflict, and tries it again in the next sync', async () => {
        const { server } = createMemorySyncServer();
        const mac = createMemorySyncDevice();
        const phone = createMemorySyncDevice();

        mac.edit('note.md', 'from mac', 1);
        phone.edit('note.md', 'from phone', 2);
        phone.edit('other.md', 'other', 2);
        await syncVault(mac.device, server);
        await syncVault(phone.device, server);
        await syncVault(phone.device, server);

        const actions = phone.takeActions();
        const contents = phone.getContents();

        expect(actions).toEqual([
            'failed note.md',
            'uploaded other.md',
            'failed note.md',
        ]);
        expect(contents).toEqual({
            'note.md': 'from phone',
            'other.md': 'other',
        });
    });
});
