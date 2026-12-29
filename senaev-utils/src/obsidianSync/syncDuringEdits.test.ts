import {
    describe, expect, it,
} from 'vitest';

import type { RelativePath } from '../types/Path/RelativePath';

import { syncVault } from './syncVault';
import { createMemorySyncClient, type MemorySyncClient } from './test-utils/createMemorySyncClient.test-util';
import { createMemorySyncServer } from './test-utils/createMemorySyncServer.test-util';

function edit(client: MemorySyncClient, path: RelativePath, text: string): void {
    client.edit({
        path,
        text,
        modifiedAt: 2,
    });
}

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

        edit(mac, path, macText);
        await syncVault(mac.device, server);
        await syncVault(phone.device, {
            ...server,
            readContent: (hash) => {
                edit(phone, path, phoneText);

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

        edit(phone, 'note.md', 'first edit');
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

    it('G9: gets the newest version next time when the server replaces the file before the download', async () => {
        const {
            server, mac, phone,
        } = await createSyncedDevices();

        edit(mac, 'note.md', 'second');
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

        edit(mac, 'a?.md', 'X');
        edit(mac, 'b.md', 'Y');
        await syncVault(mac.device, server);
        await syncVault(phoneWithForbiddenName, server);

        const firstActions = phone.takeActions();

        edit(mac, 'c.md', 'Z');
        await syncVault(mac.device, server);
        await syncVault(phoneWithForbiddenName, server);

        const secondActions = phone.takeActions();
        const contents = mac.getContents();

        expect(firstActions).toEqual([
            'failed a?.md',
            'downloaded b.md',
        ]);
        expect(secondActions).toEqual([
            'failed a?.md',
            'downloaded c.md',
        ]);
        expect(contents['a?.md']).toBe('X');
    });
});
