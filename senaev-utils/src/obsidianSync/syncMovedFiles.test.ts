import {
    describe, expect, it,
} from 'vitest';

import type { RelativePath } from '../types/Path/RelativePath';
import { getObjectEntries } from '../utils/Object/getObjectEntries/getObjectEntries';

import { syncVault } from './syncVault';
import { createMemorySyncClient, type MemorySyncClient } from './test-utils/createMemorySyncClient.test-util';
import { createMemorySyncServer } from './test-utils/createMemorySyncServer.test-util';
import { doNothing, syncAfterChanges } from './test-utils/syncAfterChanges.test-util';

function edit(client: MemorySyncClient, files: Record<RelativePath, string>): void {
    for (const [
        path,
        text,
    ] of getObjectEntries(files)) {
        client.edit({
            path,
            text,
            modifiedAt: 2,
        });
    }
}

function move({
    from, to, text,
}: { from: RelativePath; to: RelativePath; text: string }): (client: MemorySyncClient) => void {
    return (client) => {
        client.remove(from);
        edit(client, { [to]: text });
    };
}

describe('a sync of moved files', () => {
    it.each([
        {
            name: 'E1: does not send the contents again in any direction',
            files: { 'old.md': 'X' },
            changeMac: move({
                from: 'old.md',
                to: 'new.md',
                text: 'X',
            }),
            changePhone: doNothing,
            contents: { 'new.md': 'X' },
            sentContents: [],
        },
        {
            name: 'E2: sends a file that is moved and edited',
            files: { 'old.md': 'X' },
            changeMac: move({
                from: 'old.md',
                to: 'new.md',
                text: 'Y',
            }),
            changePhone: doNothing,
            contents: { 'new.md': 'Y' },
            sentContents: [
                'upload Y',
                'download Y',
            ],
        },
        {
            name: 'E3: keeps a file moved here and edited there at both paths',
            files: { 'old.md': 'X' },
            changeMac: (mac: MemorySyncClient) => edit(mac, { 'old.md': 'Y' }),
            changePhone: move({
                from: 'old.md',
                to: 'new.md',
                text: 'X',
            }),
            contents: {
                'old.md': 'Y',
                'new.md': 'X',
            },
            // The server has X only until Y replaces it, so the phone sends it again.
            sentContents: [
                'upload Y',
                'upload X',
                'download Y',
                'download X',
            ],
        },
        {
            name: 'E4: keeps both paths when two devices move a file to different ones',
            files: { 'old.md': 'X' },
            changeMac: move({
                from: 'old.md',
                to: 'mac.md',
                text: 'X',
            }),
            changePhone: move({
                from: 'old.md',
                to: 'phone.md',
                text: 'X',
            }),
            contents: {
                'mac.md': 'X',
                'phone.md': 'X',
            },
            sentContents: [],
        },
        {
            name: 'E5: moves a folder with its files and deletes the old one',
            files: {
                'old/one.md': 'X',
                'old/two.md': 'Y',
            },
            changeMac: (mac: MemorySyncClient) => {
                mac.remove('old');
                edit(mac, {
                    'new/one.md': 'X',
                    'new/two.md': 'Y',
                });
            },
            changePhone: doNothing,
            contents: {
                new: null,
                'new/one.md': 'X',
                'new/two.md': 'Y',
            },
            sentContents: [],
        },
        {
            name: 'E6: swaps the paths of two files',
            files: {
                'one.md': 'X',
                'two.md': 'Y',
            },
            changeMac: (mac: MemorySyncClient) => edit(mac, {
                'one.md': 'Y',
                'two.md': 'X',
            }),
            changePhone: doNothing,
            contents: {
                'one.md': 'Y',
                'two.md': 'X',
            },
            // After the first file is replaced, X is nowhere on the other side.
            sentContents: [
                'upload X',
                'download X',
            ],
        },
    ])('$name', async ({
        files, changeMac, changePhone, contents, sentContents,
    }) => {
        const result = await syncAfterChanges({
            prepare: (mac) => getObjectEntries<RelativePath, string>(files).forEach(([
                path,
                text,
            ]) => mac.edit({
                path,
                text,
                modifiedAt: 1,
            })),
            changeMac,
            changePhone,
        });

        expect(result.contents).toEqual(contents);
        expect(result.sentContents).toEqual(sentContents);
    });

    it('E8: deletes the old path later when the connection is lost after the new one is saved', async () => {
        const { server } = createMemorySyncServer();
        const mac = createMemorySyncClient();
        const phone = createMemorySyncClient();

        edit(mac, { 'old.md': 'X' });
        await syncVault(mac.device, server);
        await syncVault(phone.device, server);
        move({
            from: 'old.md',
            to: 'new.md',
            text: 'X',
        })(mac);
        await syncVault(mac.device, {
            ...server,
            write: (request) => request.change.type === 'deleted'
                ? Promise.reject(new Error('No connection'))
                : server.write(request),
        });
        await syncVault(phone.device, server);

        const contentsAfterFailure = phone.getContents();

        await syncVault(mac.device, server);
        await syncVault(phone.device, server);

        const contents = phone.getContents();

        expect(contentsAfterFailure).toEqual({
            'old.md': 'X',
            'new.md': 'X',
        });
        expect(contents).toEqual({ 'new.md': 'X' });
    });
});
