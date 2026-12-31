import {
    describe, expect, it,
} from 'vitest';

import { syncVault } from './syncVault';
import { createMemorySyncClient, type MemorySyncClient } from './test-utils/createMemorySyncClient.test-util';
import { createMemorySyncServer } from './test-utils/createMemorySyncServer.test-util';
import { doNothing } from './test-utils/syncAfterChanges.test-util';
import { editFiles } from './test-utils/writeFiles.test-util';

async function createSyncedDevices() {
    const { server } = createMemorySyncServer();
    const mac = createMemorySyncClient();
    const phone = createMemorySyncClient();

    mac.edit({
        path: 'note.md',
        text: 'one\ntwo\nthree',
        modifiedAt: 1,
    });
    await syncVault(mac.device, server);
    await syncVault(phone.device, server);
    phone.takeActions();

    return {
        server,
        mac,
        phone,
    };
}

describe('a sync while files change', () => {
    it.each([
        {
            name: 'G6: does not overwrite an edit that the user makes during the download',
            path: 'note.md',
            macText: 'one, mac\ntwo\nthree',
            phoneText: 'one\ntwo\nthree, phone',
            merged: 'one, mac\ntwo\nthree, phone',
        },
        {
            name: 'G8: does not overwrite a file that the user creates during the download',
            path: 'new.md',
            macText: 'mac',
            phoneText: 'phone',
            merged: 'mac\nphone',
        },
    ])('$name', async ({
        path, macText, phoneText, merged,
    }) => {
        const {
            server, mac, phone,
        } = await createSyncedDevices();

        editFiles(mac, { [path]: macText });
        await syncVault(mac.device, server);
        await syncVault(phone.device, {
            ...server,
            readContent: (hash) => {
                editFiles(phone, { [path]: phoneText });

                return server.readContent(hash);
            },
        });

        const contentsAfterEdit = phone.getContents();

        await syncVault(phone.device, server);
        await syncVault(mac.device, server);

        const phoneContents = phone.getContents();
        const macContents = mac.getContents();

        expect(contentsAfterEdit[path]).toBe(phoneText);
        expect(phoneContents[path]).toBe(merged);
        expect(macContents).toEqual(phoneContents);
    });

    it('G7: uploads an edit that the user makes during an upload next time', async () => {
        const {
            server, mac, phone,
        } = await createSyncedDevices();

        editFiles(phone, { 'note.md': 'first edit' });
        await syncVault(phone.device, {
            ...server,
            write: (request) => {
                phone.edit({
                    path: 'note.md',
                    text: 'second edit',
                    modifiedAt: 3,
                });

                return server.write(request);
            },
        });
        await syncVault(mac.device, server);

        const contentsAfterEdit = mac.getContents();

        await syncVault(phone.device, server);
        await syncVault(mac.device, server);

        const contents = mac.getContents();

        expect(contentsAfterEdit).toEqual({ 'note.md': 'first edit' });
        expect(contents).toEqual({ 'note.md': 'second edit' });
    });

    it.each([
        {
            name: 'a deletion',
            change: (phone: MemorySyncClient) => phone.remove('note.md'),
            undo: (phone: MemorySyncClient) => phone.edit({
                path: 'note.md',
                text: 'one\ntwo\nthree',
                modifiedAt: 1,
            }),
        },
        {
            name: 'an edit',
            change: (phone: MemorySyncClient) => editFiles(phone, { 'note.md': 'edited' }),
            undo: (phone: MemorySyncClient) => phone.edit({
                path: 'note.md',
                text: 'one\ntwo\nthree',
                modifiedAt: 3,
            }),
        },
    ])('G12: keeps the undo of $name whose answer from the server was lost', async ({ change, undo }) => {
        const {
            server, mac, phone,
        } = await createSyncedDevices();

        change(phone);
        await syncVault(phone.device, {
            ...server,
            write: async (request) => {
                await server.write(request);

                throw new Error('No connection');
            },
        });
        undo(phone);
        await syncVault(phone.device, server);
        await syncVault(mac.device, server);

        const phoneContents = phone.getContents();
        const macContents = mac.getContents();

        expect(phoneContents).toEqual({ 'note.md': 'one\ntwo\nthree' });
        expect(macContents).toEqual({ 'note.md': 'one\ntwo\nthree' });
    });

    it.each([
        {
            name: 'deleted',
            replaceFile: doNothing,
            expected: { 'new.md': 'from a template' },
        },
        {
            name: 'replaced by a folder',
            replaceFile: (phone: MemorySyncClient) => phone.createFolder('new.md'),
            expected: {
                'new.md': null,
                'new (Conflicted copy).md': 'from a template',
            },
        },
    ])('G13: keeps the file of another device that is equal to one whose upload failed and that is $name here', async ({
        replaceFile, expected,
    }) => {
        const {
            server, mac, phone,
        } = await createSyncedDevices();

        editFiles(phone, { 'new.md': 'from a template' });
        await syncVault(phone.device, {
            ...server,
            write: () => Promise.reject(new Error('No connection')),
        });
        phone.remove('new.md');
        replaceFile(phone);
        editFiles(mac, { 'new.md': 'from a template' });
        await syncVault(mac.device, server);
        await syncVault(phone.device, server);
        await syncVault(mac.device, server);

        const phoneContents = phone.getContents();
        const macContents = mac.getContents();

        expect(phoneContents).toEqual({
            'note.md': 'one\ntwo\nthree',
            ...expected,
        });
        expect(macContents).toEqual(phoneContents);
    });

    it('G9: gets the newest version next time when the server replaces the file before the download', async () => {
        const {
            server, mac, phone,
        } = await createSyncedDevices();

        editFiles(mac, { 'note.md': 'second' });
        await syncVault(mac.device, server);
        await syncVault(phone.device, {
            ...server,
            getChanges: async (after) => {
                const changes = await server.getChanges(after);

                mac.edit({
                    path: 'note.md',
                    text: 'third',
                    modifiedAt: 3,
                });
                await syncVault(mac.device, server);

                return changes;
            },
        });

        const failedActions = phone.takeActions();

        await syncVault(phone.device, server);

        const contents = phone.getContents();

        expect(failedActions).toEqual(['failed note.md']);
        expect(contents).toEqual({ 'note.md': 'third' });
    });

    it('G10: syncs all other files when one always fails, and tries that one again each time', async () => {
        const {
            server, mac, phone,
        } = await createSyncedDevices();
        const { fileSystem } = phone.device;
        const phoneWithForbiddenName = {
            ...phone.device,
            fileSystem: {
                ...fileSystem,
                writeFile: (...args: Parameters<typeof fileSystem.writeFile>) => args[0] === 'a?.md'
                    ? Promise.reject(new Error('Forbidden name'))
                    : fileSystem.writeFile(...args),
            },
        };

        editFiles(mac, {
            'a?.md': 'X',
            'b.md': 'Y',
        });
        await syncVault(mac.device, server);
        await syncVault(phoneWithForbiddenName, server);

        // The downloads run at the same time, so they can end in any order.
        const firstActions = phone.takeActions().sort();

        editFiles(mac, { 'c.md': 'Z' });
        await syncVault(mac.device, server);
        await syncVault(phoneWithForbiddenName, server);

        const secondActions = phone.takeActions().sort();
        const contents = mac.getContents();

        expect(firstActions).toEqual([
            'downloaded b.md',
            'failed a?.md',
        ]);
        expect(secondActions).toEqual([
            'downloaded c.md',
            'failed a?.md',
        ]);
        expect(contents['a?.md']).toBe('X');
    });
});
