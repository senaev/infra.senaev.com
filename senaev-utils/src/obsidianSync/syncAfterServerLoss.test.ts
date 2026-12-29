import {
    describe, expect, it,
} from 'vitest';

import type { UnixTimeMs } from '../types/Time/UnixTimeMs';

import { syncVault } from './syncVault';
import { createMemorySyncClient, type MemorySyncClient } from './test-utils/createMemorySyncClient.test-util';
import { createMemorySyncServer } from './test-utils/createMemorySyncServer.test-util';

type FileVersion = {
    text: string;
    modifiedAt: UnixTimeMs;
};

const LAST: FileVersion = {
    text: 'one\ntwo\nthree',
    modifiedAt: 5,
};
const EDITED: FileVersion = {
    text: 'one, edited\ntwo\nthree',
    modifiedAt: 9,
};
const OTHER: FileVersion = {
    text: 'one\ntwo\nthree, other',
    modifiedAt: 1,
};

function editNote(client: MemorySyncClient, version: FileVersion): void {
    client.edit({
        path: 'note.md',
        ...version,
    });
}

/** Both devices have the first version of the note, and the mac also has a newer one that the phone has not seen. */
async function createOldPhone() {
    const memoryServer = createMemorySyncServer();
    const { server } = memoryServer;
    const mac = createMemorySyncClient();
    const phone = createMemorySyncClient();

    editNote(mac, LAST);
    await syncVault(mac.device, server);
    await syncVault(phone.device, server);
    editNote(mac, EDITED);
    await syncVault(mac.device, server);
    mac.takeActions();
    phone.takeActions();

    return {
        ...memoryServer,
        mac,
        phone,
    };
}

describe('a sync after the server has lost everything', () => {
    it.each([
        {
            name: 'D1: uploads a file that did not change',
            last: LAST,
            local: LAST,
            serverVersion: null,
            expected: LAST.text,
            actions: ['uploaded note.md'],
        },
        {
            name: 'D2: uploads a changed file',
            last: LAST,
            local: EDITED,
            serverVersion: null,
            expected: EDITED.text,
            actions: ['uploaded note.md'],
        },
        {
            name: 'D3: forgets a file that is nowhere',
            last: LAST,
            local: null,
            serverVersion: null,
            expected: undefined,
            actions: [],
        },
        {
            name: 'D4: downloads a file that is deleted only here',
            last: LAST,
            local: null,
            serverVersion: LAST,
            expected: LAST.text,
            actions: ['downloaded note.md'],
        },
        {
            name: 'D5: sends nothing for equal files',
            last: LAST,
            local: LAST,
            serverVersion: LAST,
            expected: LAST.text,
            actions: [],
        },
        {
            name: 'D6: keeps the lines of both versions when only the server has another one',
            last: LAST,
            local: LAST,
            serverVersion: EDITED,
            expected: 'one, edited\none\ntwo\nthree',
            actions: [
                'conflict_resolved note.md',
                'uploaded note.md',
            ],
        },
        {
            name: 'D8: uploads an edit of the server version',
            last: LAST,
            local: EDITED,
            serverVersion: LAST,
            expected: EDITED.text,
            actions: ['uploaded note.md'],
        },
        {
            name: 'D8: the same for an edit with an older modification time',
            last: LAST,
            local: OTHER,
            serverVersion: LAST,
            expected: OTHER.text,
            actions: ['uploaded note.md'],
        },
        {
            name: 'D9: keeps the lines of both versions when both are changed',
            last: LAST,
            local: OTHER,
            serverVersion: EDITED,
            expected: 'one, edited\none\ntwo\nthree\nthree, other',
            actions: [
                'conflict_resolved note.md',
                'uploaded note.md',
            ],
        },
        {
            name: 'D10: deletes a file that the server knows as deleted',
            last: LAST,
            local: LAST,
            serverVersion: 'deleted' as const,
            expected: undefined,
            actions: ['deleted_here note.md'],
        },
        {
            name: 'D11: uploads a changed file that the server knows as deleted',
            last: LAST,
            local: EDITED,
            serverVersion: 'deleted' as const,
            expected: EDITED.text,
            actions: ['uploaded note.md'],
        },
        {
            name: 'D12: downloads a new file',
            last: null,
            local: null,
            serverVersion: LAST,
            expected: LAST.text,
            actions: ['downloaded note.md'],
        },
    ])('$name', async ({
        last, local, serverVersion, expected, actions,
    }) => {
        const { server, loseEverything } = createMemorySyncServer();
        const mac = createMemorySyncClient();
        const phone = createMemorySyncClient();

        if (last !== null) {
            editNote(mac, last);
        }

        await syncVault(mac.device, server);
        mac.takeActions();
        loseEverything();

        if (serverVersion !== null) {
            editNote(phone, serverVersion === 'deleted' ? LAST : serverVersion);
            await syncVault(phone.device, server);
        }

        if (serverVersion === 'deleted') {
            phone.remove('note.md');
            await syncVault(phone.device, server);
        }

        if (local === null) {
            mac.remove('note.md');
        } else {
            editNote(mac, local);
        }

        await syncVault(mac.device, server);

        const macActions = mac.takeActions();

        await syncVault(phone.device, server);
        await syncVault(mac.device, server);

        const lateActions = mac.takeActions();
        const macContents = mac.getContents();
        const phoneContents = phone.getContents();

        expect(macActions).toEqual(actions);
        expect(lateActions).toEqual([]);
        expect(macContents['note.md']).toBe(expected);
        expect(phoneContents).toEqual(macContents);
    });

    it.each([
        {
            name: 'D13: keeps the newest text when the newest device connects first',
            isOldDeviceFirst: false,
            phoneVersion: LAST,
            expected: 'one, edited\none\ntwo\nthree',
        },
        {
            name: 'D14: the same when the old device connects first',
            isOldDeviceFirst: true,
            phoneVersion: LAST,
            expected: 'one\none, edited\ntwo\nthree',
        },
        {
            name: 'D21: keeps the edits of both devices when the old one has an unsent edit',
            isOldDeviceFirst: true,
            phoneVersion: OTHER,
            expected: 'one\none, edited\ntwo\nthree, other\nthree',
        },
    ])('$name', async ({
        isOldDeviceFirst, phoneVersion, expected,
    }) => {
        const {
            server, loseEverything, mac, phone,
        } = await createOldPhone();
        const clients = isOldDeviceFirst
            ? [
                phone,
                mac,
                phone,
            ]
            : [
                mac,
                phone,
                mac,
            ];

        editNote(phone, phoneVersion);
        loseEverything();

        for (const { device } of clients) {
            await syncVault(device, server);
        }

        const macContents = mac.getContents();
        const phoneContents = phone.getContents();

        expect(macContents).toEqual({ 'note.md': expected });
        expect(phoneContents).toEqual(macContents);
    });

    it('D7: keeps both versions of a file that cannot be merged', async () => {
        const { server, loseEverything } = createMemorySyncServer();
        const mac = createMemorySyncClient();
        const phone = createMemorySyncClient();

        mac.edit({
            path: 'image.png',
            text: 'from mac',
            modifiedAt: 1,
        });
        await syncVault(mac.device, server);
        loseEverything();
        phone.edit({
            path: 'image.png',
            text: 'from phone',
            modifiedAt: 2,
        });
        await syncVault(phone.device, server);
        await syncVault(mac.device, server);
        await syncVault(phone.device, server);

        const macContents = mac.getContents();
        const phoneContents = phone.getContents();

        expect(macContents).toEqual({
            'image.png': 'from phone',
            'image (Conflicted copy).png': 'from mac',
        });
        expect(phoneContents).toEqual(macContents);
    });

    it('D18: brings back all files when everything is lost again during the upload', async () => {
        const { server, loseEverything } = createMemorySyncServer();
        const mac = createMemorySyncClient();
        const phone = createMemorySyncClient();
        let writesCount = 0;

        [
            'a/one.md',
            'a/two.md',
        ].forEach((path) => mac.edit({
            path,
            text: path,
            modifiedAt: 1,
        }));
        await syncVault(mac.device, server);
        loseEverything();
        await syncVault(mac.device, {
            ...server,
            write: (request) => {
                writesCount += 1;

                if (writesCount === 3) {
                    loseEverything();
                }

                return server.write(request);
            },
        });
        await syncVault(phone.device, server);

        const contents = phone.getContents();

        expect(contents).toEqual({
            a: null,
            'a/one.md': 'a/one.md',
            'a/two.md': 'a/two.md',
        });
    });

    it('D19: brings back a deleted file from a device that has not seen the deletion', async () => {
        const {
            server, loseEverything, mac, phone,
        } = await createOldPhone();

        mac.remove('note.md');
        await syncVault(mac.device, server);
        loseEverything();
        await syncVault(mac.device, server);
        await syncVault(phone.device, server);
        await syncVault(mac.device, server);

        const contents = mac.getContents();

        expect(contents).toEqual({ 'note.md': LAST.text });
    });

    it('D20: gets every path also when the new state has more versions than the old one', async () => {
        const { server, loseEverything } = createMemorySyncServer();
        const mac = createMemorySyncClient();
        const phone = createMemorySyncClient();
        const paths = [
            'note.md',
            'two.md',
            'three.md',
        ];

        editNote(mac, LAST);
        await syncVault(mac.device, server);
        loseEverything();
        paths.forEach((path) => phone.edit({
            path,
            ...LAST,
        }));
        await syncVault(phone.device, server);
        await syncVault(mac.device, server);

        const contents = mac.getContents();

        expect(contents).toEqual({
            'note.md': LAST.text,
            'two.md': LAST.text,
            'three.md': LAST.text,
        });
    });

    it('deletes a file that the user deletes after it is uploaded again, also when the sync is not finished', async () => {
        const { server, loseEverything } = createMemorySyncServer();
        const mac = createMemorySyncClient();

        editNote(mac, LAST);
        mac.edit({
            path: 'other.md',
            text: 'other',
            modifiedAt: 1,
        });
        await syncVault(mac.device, server);
        loseEverything();
        await syncVault(mac.device, {
            ...server,
            write: (request) => request.path === 'other.md'
                ? Promise.reject(new Error('No connection'))
                : server.write(request),
        });
        mac.remove('note.md');
        await syncVault(mac.device, server);

        const contents = mac.getContents();

        expect(contents).toEqual({ 'other.md': 'other' });
    });
});

describe('a sync after the server has lost one file', () => {
    it('D15: brings back only this file', async () => {
        const {
            server, loseFiles, mac, phone,
        } = await createOldPhone();

        mac.edit({
            path: 'other.md',
            text: 'other',
            modifiedAt: 1,
        });
        await syncVault(mac.device, server);
        await syncVault(phone.device, server);
        mac.takeActions();
        phone.takeActions();
        loseFiles(['note.md']);
        await syncVault(phone.device, server);
        await syncVault(mac.device, server);

        const phoneActions = phone.takeActions();
        const macActions = mac.takeActions();

        expect(phoneActions).toEqual(['uploaded note.md']);
        expect(macActions).toEqual([]);
    });

    it('D16: changes nothing when the file is on no device', async () => {
        const { server, loseFiles } = createMemorySyncServer();
        const mac = createMemorySyncClient();
        const phone = createMemorySyncClient();

        editNote(mac, LAST);
        mac.edit({
            path: 'other.md',
            text: 'other',
            modifiedAt: 1,
        });
        await syncVault(mac.device, server);
        mac.takeActions();
        mac.remove('note.md');
        loseFiles(['note.md']);
        await syncVault(mac.device, server);
        await syncVault(phone.device, server);

        const actions = mac.takeActions();
        const contents = phone.getContents();

        expect(actions).toEqual([]);
        expect(contents).toEqual({ 'other.md': 'other' });
    });

    it('D17: does not overwrite a file with an upload for the old state', async () => {
        const {
            server, loseEverything, mac, phone,
        } = await createOldPhone();
        let isLost = false;

        editNote(phone, OTHER);
        await syncVault(phone.device, {
            ...server,
            write: async (request) => {
                if (!isLost) {
                    isLost = true;
                    loseEverything();
                    await syncVault(mac.device, server);
                }

                return server.write(request);
            },
        });

        const actions = phone.takeActions();
        const contents = phone.getContents();

        expect(actions).toContain('upload_outdated note.md');
        expect(contents).toEqual({ 'note.md': 'one, edited\ntwo\nthree, other' });
    });
});
