import {
    describe, expect, it,
} from 'vitest';

import type { RelativePath } from '../types/Path/RelativePath';
import type { UnixTimeMs } from '../types/Time/UnixTimeMs';
import { getObjectEntries } from '../utils/Object/getObjectEntries/getObjectEntries';

import { syncVault } from './syncVault';
import { createMemorySyncClient, type MemorySyncClient } from './test-utils/createMemorySyncClient.test-util';
import { createMemorySyncServer } from './test-utils/createMemorySyncServer.test-util';
import { doNothing, syncAfterChanges } from './test-utils/syncAfterChanges.test-util';

type Files = Record<RelativePath, string>;

function writeFiles({
    client, files, modifiedAt,
}: { client: MemorySyncClient; files: Files; modifiedAt: UnixTimeMs }): void {
    for (const [
        path,
        text,
    ] of getObjectEntries(files)) {
        client.edit({
            path,
            text,
            modifiedAt,
        });
    }
}

function prepare(files: Files): (client: MemorySyncClient) => void {
    return (client) => writeFiles({
        client,
        files,
        modifiedAt: 1,
    });
}

/** The user deletes the old paths and writes the new files. */
function change(removed: RelativePath[], files: Files): (client: MemorySyncClient) => void {
    return (client) => {
        removed.forEach(client.remove);
        writeFiles({
            client,
            files,
            modifiedAt: 2,
        });
    };
}

describe('a sync of moved files', () => {
    it.each([
        {
            name: 'E1: moves a file',
            files: { 'old.md': 'X' },
            changeMac: change(['old.md'], { 'new.md': 'X' }),
            changePhone: doNothing,
            contents: { 'new.md': 'X' },
        },
        {
            name: 'E2: moves an edited file',
            files: { 'old.md': 'X' },
            changeMac: change(['old.md'], { 'new.md': 'Y' }),
            changePhone: doNothing,
            contents: { 'new.md': 'Y' },
        },
        {
            name: 'E3: keeps a file moved here and edited there at both paths',
            files: { 'old.md': 'X' },
            changeMac: change([], { 'old.md': 'Y' }),
            changePhone: change(['old.md'], { 'new.md': 'X' }),
            contents: {
                'old.md': 'Y',
                'new.md': 'X',
            },
        },
        {
            name: 'E4: keeps both paths when two devices move a file to different ones',
            files: { 'old.md': 'X' },
            changeMac: change(['old.md'], { 'mac.md': 'X' }),
            changePhone: change(['old.md'], { 'phone.md': 'X' }),
            contents: {
                'mac.md': 'X',
                'phone.md': 'X',
            },
        },
        {
            name: 'E5: moves a folder with its files and deletes the old one',
            files: {
                'old/one.md': 'X',
                'old/two.md': 'Y',
            },
            changeMac: change(['old'], {
                'new/one.md': 'X',
                'new/two.md': 'Y',
            }),
            changePhone: doNothing,
            contents: {
                new: null,
                'new/one.md': 'X',
                'new/two.md': 'Y',
            },
        },
        {
            name: 'E6: swaps the paths of two files',
            files: {
                'one.md': 'X',
                'two.md': 'Y',
            },
            changeMac: change([], {
                'one.md': 'Y',
                'two.md': 'X',
            }),
            changePhone: doNothing,
            contents: {
                'one.md': 'Y',
                'two.md': 'X',
            },
        },
        {
            name: 'E7: changes only the letter case of a file',
            files: { 'Note.md': 'X' },
            changeMac: change(['Note.md'], { 'note.md': 'X' }),
            changePhone: doNothing,
            contents: { 'note.md': 'X' },
        },
        {
            name: 'E7: changes only the letter case of a folder, and one of its files is deleted',
            files: {
                'Work/Plans/one.md': 'X',
                'Work/Plans/two.md': 'Y',
                'Work/three.md': 'Z',
            },
            changeMac: change(['Work'], {
                'work/Plans/one.md': 'X',
                'work/three.md': 'Z',
            }),
            changePhone: doNothing,
            contents: {
                work: null,
                'work/Plans': null,
                'work/Plans/one.md': 'X',
                'work/three.md': 'Z',
            },
        },
    ])('$name', async ({
        files, changeMac, changePhone, contents,
    }) => {
        const result = await syncAfterChanges({
            prepare: prepare(files),
            changeMac,
            changePhone,
        });

        expect(result.contents).toEqual(contents);
    });

    it.each([
        {
            name: 'E8: deletes the old path later when the connection is lost after the new one is saved',
            newPath: 'new.md',
            contentsAfterFailure: {
                'old.md': 'X',
                'new.md': 'X',
            },
        },
        {
            name: 'E7, E8: keeps the old name in another letter case until the server deletes it',
            newPath: 'Old.md',
            contentsAfterFailure: { 'old.md': 'X' },
        },
    ])('$name', async ({ newPath, contentsAfterFailure }) => {
        const { server } = createMemorySyncServer();
        const mac = createMemorySyncClient();
        const phone = createMemorySyncClient();

        prepare({ 'old.md': 'X' })(mac);
        await syncVault(mac.device, server);
        await syncVault(phone.device, server);
        change(['old.md'], { [newPath]: 'X' })(mac);
        await syncVault(mac.device, {
            ...server,
            write: (request) => request.change.type === 'deleted'
                ? Promise.reject(new Error('No connection'))
                : server.write(request),
        });
        await syncVault(phone.device, server);

        const phoneAfterFailure = phone.getContents();

        await syncVault(mac.device, server);
        await syncVault(phone.device, server);

        const contents = phone.getContents();

        expect(phoneAfterFailure).toEqual(contentsAfterFailure);
        expect(contents).toEqual({ [newPath]: 'X' });
    });
});
