import {
    describe, expect, it,
} from 'vitest';

import type { UnsignedInteger } from '../types/Number/UnsignedInteger';
import type { RelativePath } from '../types/Path/RelativePath';
import type { UnixTimeMs } from '../types/Time/UnixTimeMs';
import type { Sha256Hash } from '../utils/crypto/sha256/Sha256Hash';
import { prettyStringify } from '../utils/prettyStringify';

import { hashFileContent } from './hashFileContent';
import { syncVault } from './syncVault';
import { createMemorySyncClient, type MemorySyncClient } from './test-utils/createMemorySyncClient.test-util';
import { createMemorySyncServer } from './test-utils/createMemorySyncServer.test-util';
import { doNothing, syncAfterChanges } from './test-utils/syncAfterChanges.test-util';
import type { SyncApi, SyncConflictReport } from './SyncApi';

const SETTINGS_PATH = '.obsidian/app.json';

function hashText(text: string | undefined): Promise<Sha256Hash> {
    const content = new TextEncoder().encode(text);

    return hashFileContent(content);
}

/** `null` deletes the file. */
function changeFile({
    path, text, modifiedAt,
}: { path: RelativePath; text: string | null; modifiedAt: UnixTimeMs }): (client: MemorySyncClient) => void {
    return (client) => {
        if (text === null) {
            client.remove(path);

            return;
        }

        client.edit({
            path,
            text,
            modifiedAt,
        });
    };
}

function createMergeReport(path: RelativePath, linesKeptTwice: UnsignedInteger) {
    return {
        path,
        result: {
            type: 'merged_texts',
            linesKeptTwice,
        },
    };
}

function createCopyReport(path: RelativePath, originalPath: RelativePath) {
    return {
        path,
        result: {
            type: 'conflicted_copy',
            originalPath,
        },
    };
}

/** The phone has edited a note that the mac has changed on the server. */
async function createNoteConflict() {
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
    phone.edit({
        path: 'note.md',
        text: 'one\ntwo\nthree, phone',
        modifiedAt: 2,
    });
    phone.takeActions();

    return {
        server,
        mac,
        phone,
    };
}

describe('resolveConflict', () => {
    it.each([
        {
            name: 'B1: merges edits of different lines',
            path: 'note.md',
            base: 'one\ntwo\nthree',
            mac: 'one\ntwo\nthree, mac',
            phone: 'one, phone\ntwo\nthree',
            contents: { 'note.md': 'one, phone\ntwo\nthree, mac' },
            reports: [createMergeReport('note.md', 0)],
        },
        {
            name: 'B2: merges different words of one line',
            path: 'note.md',
            base: 'Monday at 10',
            mac: 'Monday at 12',
            phone: 'Tuesday at 10',
            contents: { 'note.md': 'Tuesday at 12' },
            reports: [createMergeReport('note.md', 0)],
        },
        {
            name: 'B2a, B14: keeps and reports both lines with the same words changed',
            path: 'note.md',
            base: 'Meet on Monday',
            mac: 'Meet on Friday',
            phone: 'Meet on Tuesday',
            contents: { 'note.md': 'Meet on Friday\nMeet on Tuesday' },
            reports: [createMergeReport('note.md', 1)],
        },
        {
            name: 'B3: takes the server text when the local one is empty',
            path: 'note.md',
            base: 'X',
            mac: 'Y',
            phone: '',
            contents: { 'note.md': 'Y' },
            reports: [],
        },
        {
            name: 'B4: keeps the different lines of a note created on both sides',
            path: 'note.md',
            base: null,
            mac: '# Day\nfrom mac',
            phone: '# Day\nfrom phone',
            contents: { 'note.md': '# Day\nfrom mac\nfrom phone' },
            reports: [createMergeReport('note.md', 1)],
        },
        {
            name: 'B6: merges different settings',
            path: SETTINGS_PATH,
            base: '{"size":1,"theme":"light"}',
            mac: '{"size":2,"theme":"light"}',
            phone: '{"size":1,"theme":"dark"}',
            contents: {
                [SETTINGS_PATH]: prettyStringify({
                    size: 2,
                    theme: 'dark',
                }),
            },
            reports: [
                {
                    path: SETTINGS_PATH,
                    result: {
                        type: 'merged_settings',
                        keysWithLostLocalValue: [],
                    },
                },
            ],
        },
        {
            name: 'B6a, B17: reports a lost setting also when the result is the server version',
            path: SETTINGS_PATH,
            base: '{"size":1}',
            mac: prettyStringify({ size: 2 }),
            phone: '{"size":3}',
            contents: { [SETTINGS_PATH]: prettyStringify({ size: 2 }) },
            reports: [
                {
                    path: SETTINGS_PATH,
                    result: {
                        type: 'merged_settings',
                        keysWithLostLocalValue: ['size'],
                    },
                },
            ],
        },
        {
            name: 'B6f: keeps both files when the settings are not valid',
            path: SETTINGS_PATH,
            base: '{}',
            mac: '{"size":2}',
            phone: '{"size":',
            contents: {
                [SETTINGS_PATH]: '{"size":2}',
                '.obsidian/app (Conflicted copy).json': '{"size":',
            },
            reports: [createCopyReport('.obsidian/app (Conflicted copy).json', SETTINGS_PATH)],
        },
        {
            name: 'B7, B15: keeps both versions of any other file',
            path: 'image.png',
            base: 'X',
            mac: 'Y',
            phone: 'Z',
            contents: {
                'image.png': 'Y',
                'image (Conflicted copy).png': 'Z',
            },
            reports: [createCopyReport('image (Conflicted copy).png', 'image.png')],
        },
        {
            name: 'B7b: the same for a file created on both sides',
            path: 'image.png',
            base: null,
            mac: 'Y',
            phone: 'Z',
            contents: {
                'image.png': 'Y',
                'image (Conflicted copy).png': 'Z',
            },
            reports: [createCopyReport('image (Conflicted copy).png', 'image.png')],
        },
        {
            name: 'B8: brings back a file that is deleted here and edited there',
            path: 'note.md',
            base: 'X',
            mac: 'Y',
            phone: null,
            contents: { 'note.md': 'Y' },
            reports: [],
        },
        {
            name: 'B9: brings back a file that is edited here and deleted there',
            path: 'note.md',
            base: 'X',
            mac: null,
            phone: 'Y',
            contents: { 'note.md': 'Y' },
            reports: [],
        },
    ])('$name', async ({
        path, base, mac, phone, contents, reports,
    }) => {
        const result = await syncAfterChanges({
            prepare: (client) => {
                client.createFolder('.obsidian');

                if (base !== null) {
                    client.edit({
                        path,
                        text: base,
                        modifiedAt: 1,
                    });
                }
            },
            changeMac: changeFile({
                path,
                text: mac,
                modifiedAt: 2,
            }),
            changePhone: changeFile({
                path,
                text: phone,
                modifiedAt: 3,
            }),
        });

        expect(result.contents).toEqual({
            '.obsidian': null,
            ...contents,
        });
        expect(result.reports).toEqual(reports);
    });

    it.each([
        {
            name: 'F6: renames a local file when the server has a folder',
            macPath: 'a/note.md',
            phonePath: 'a',
        },
        {
            name: 'F7: renames the server file when the device has a folder',
            macPath: 'a',
            phonePath: 'a/note.md',
        },
    ])('$name', async ({ macPath, phonePath }) => {
        const { contents, reports } = await syncAfterChanges({
            prepare: doNothing,
            changeMac: changeFile({
                path: macPath,
                text: `text of ${macPath}`,
                modifiedAt: 2,
            }),
            changePhone: changeFile({
                path: phonePath,
                text: `text of ${phonePath}`,
                modifiedAt: 3,
            }),
        });

        expect(contents).toEqual({
            a: null,
            'a/note.md': 'text of a/note.md',
            'a (Conflicted copy)': 'text of a',
        });
        expect(reports).toEqual([createCopyReport('a (Conflicted copy)', 'a')]);
    });

    it('F7: reports the hash of the server file, which is not on the server anymore', async () => {
        const { server } = createMemorySyncServer();
        const mac = createMemorySyncClient();
        const phone = createMemorySyncClient();
        const conflicts: (SyncConflictReport | null)[] = [];
        const serverHash = await hashText('from mac');

        mac.edit({
            path: 'a',
            text: 'from mac',
            modifiedAt: 1,
        });
        phone.edit({
            path: 'a/note.md',
            text: 'from phone',
            modifiedAt: 2,
        });
        await syncVault(mac.device, server);
        await syncVault(phone.device, {
            ...server,
            write: (request) => {
                if (request.path === 'a (Conflicted copy)' && request.change.type === 'file') {
                    conflicts.push(request.change.conflict);
                }

                return server.write(request);
            },
        });

        expect(conflicts).toEqual([
            {
                lastSyncedHash: null,
                localHash: null,
                serverHash,
                result: {
                    type: 'conflicted_copy',
                    originalPath: 'a',
                },
            },
        ]);
    });

    it('F8: takes the next free name for the copy', async () => {
        const { contents } = await syncAfterChanges({
            prepare: (mac) => {
                [
                    'image.png',
                    'image (Conflicted copy).png',
                ].forEach((path) => mac.edit({
                    path,
                    text: 'X',
                    modifiedAt: 1,
                }));
            },
            changeMac: changeFile({
                path: 'image.png',
                text: 'Y',
                modifiedAt: 2,
            }),
            changePhone: changeFile({
                path: 'image.png',
                text: 'Z',
                modifiedAt: 3,
            }),
        });

        expect(contents).toEqual({
            'image.png': 'Y',
            'image (Conflicted copy).png': 'X',
            'image (Conflicted copy 2).png': 'Z',
        });
    });

    it('does not use an equal old copy that the other device has deleted', async () => {
        const { contents } = await syncAfterChanges({
            prepare: (mac) => {
                mac.edit({
                    path: 'image.png',
                    text: 'X',
                    modifiedAt: 1,
                });
                mac.edit({
                    path: 'image (Conflicted copy).png',
                    text: 'Z',
                    modifiedAt: 1,
                });
            },
            changeMac: (mac) => {
                mac.edit({
                    path: 'image.png',
                    text: 'Y',
                    modifiedAt: 2,
                });
                mac.remove('image (Conflicted copy).png');
            },
            changePhone: changeFile({
                path: 'image.png',
                text: 'Z',
                modifiedAt: 3,
            }),
        });

        expect(contents).toEqual({
            'image.png': 'Y',
            'image (Conflicted copy 2).png': 'Z',
        });
    });

    it('B10, B11: merges again when the server changes during the sync', async () => {
        const {
            server, mac, phone,
        } = await createNoteConflict();
        const macTexts = [
            'one, mac\ntwo\nthree',
            'one, mac\ntwo, mac\nthree',
        ];

        await syncVault(phone.device, {
            ...server,
            write: async (request) => {
                const text = macTexts.shift();

                if (text !== undefined) {
                    mac.edit({
                        path: 'note.md',
                        text,
                        modifiedAt: 10 - macTexts.length,
                    });
                    await syncVault(mac.device, server);
                }

                return server.write(request);
            },
        });

        const actions = phone.takeActions();
        const contents = phone.getContents();

        expect(actions).toEqual([
            'upload_outdated note.md',
            'conflict_resolved note.md',
            'upload_outdated note.md',
            'conflict_resolved note.md',
            'uploaded note.md',
        ]);
        expect(contents).toEqual({ 'note.md': 'one, mac\ntwo, mac\nthree, phone' });
    });

    it.each([
        {
            name: 'a merge of texts',
            path: 'note.md',
            base: 'Meet on Monday',
            macTexts: [
                'Meet on Friday',
                'Meet on Friday\nBring a cake',
            ],
            phoneText: 'Meet on Tuesday',
            result: {
                type: 'merged_texts',
                linesKeptTwice: 1,
            },
        },
        {
            name: 'a lost setting',
            path: SETTINGS_PATH,
            base: '{"size":1,"theme":"light"}',
            macTexts: [
                '{"size":2,"theme":"light"}',
                '{"size":4,"theme":"light"}',
            ],
            phoneText: '{"size":3,"theme":"dark"}',
            result: {
                type: 'merged_settings',
                keysWithLostLocalValue: ['size'],
            },
        },
    ])('sends the report of $name once, also after a lost connection and a newer change', async ({
        path, base, macTexts, phoneText, result,
    }) => {
        const { server } = createMemorySyncServer();
        const mac = createMemorySyncClient();
        const phone = createMemorySyncClient();
        const conflicts: (SyncConflictReport | null)[] = [];
        const lastSyncedHash = await hashText(base);
        const localHash = await hashText(phoneText);
        const lastMacText = macTexts.at(-1);
        const serverHash = await hashText(lastMacText);

        mac.createFolder('.obsidian');
        mac.edit({
            path,
            text: base,
            modifiedAt: 1,
        });
        await syncVault(mac.device, server);
        await syncVault(phone.device, server);
        phone.edit({
            path,
            text: phoneText,
            modifiedAt: 2,
        });

        for (const [
            index,
            text,
        ] of macTexts.entries()) {
            mac.edit({
                path,
                text,
                modifiedAt: 3 + index,
            });
            await syncVault(mac.device, server);
            await syncVault(phone.device, {
                ...server,
                write: () => Promise.reject(new Error('No connection')),
            });
        }

        await syncVault(phone.device, {
            ...server,
            write: (request) => {
                conflicts.push(request.change.type === 'file' ? request.change.conflict : null);

                return server.write(request);
            },
        });
        await syncVault(mac.device, server);

        const macContents = mac.getContents();
        const phoneContents = phone.getContents();

        expect(conflicts).toEqual([
            {
                lastSyncedHash,
                localHash,
                serverHash,
                result,
            },
        ]);
        expect(macContents).toEqual(phoneContents);
    });

    it('B7: finishes in the next sync when the connection is lost after the local file is renamed', async () => {
        const { server } = createMemorySyncServer();
        const mac = createMemorySyncClient();
        const phone = createMemorySyncClient();

        await syncVault(phone.device, server);
        mac.edit({
            path: 'image.png',
            text: 'from mac',
            modifiedAt: 1,
        });
        phone.edit({
            path: 'image.png',
            text: 'from phone',
            modifiedAt: 2,
        });
        await syncVault(mac.device, server);
        await syncVault(phone.device, {
            ...server,
            readContent: () => Promise.reject(new Error('No connection')),
            write: () => Promise.reject(new Error('No connection')),
        });

        const offlineContents = phone.getContents();

        await syncVault(phone.device, server);

        const contents = phone.getContents();

        expect(offlineContents).toEqual({ 'image (Conflicted copy).png': 'from phone' });
        expect(contents).toEqual({
            'image.png': 'from mac',
            'image (Conflicted copy).png': 'from phone',
        });
    });

    it('B13: keeps both files when a note is not a valid text', async () => {
        const {
            server, mac, phone,
        } = await createNoteConflict();
        const file = await mac.device.fileSystem.readFile('note.md');

        await mac.device.fileSystem.writeFile('note.md', {
            replaced: file?.content ?? null,
            file: {
                content: new Uint8Array([0xff]),
                createdAt: 1,
                modifiedAt: 3,
            },
        });
        await syncVault(mac.device, server);
        await syncVault(phone.device, server);

        const contents = phone.getContents();

        expect(contents).toEqual({
            'note.md': '�',
            'note (Conflicted copy).md': 'one\ntwo\nthree, phone',
        });
    });

    it.each([
        {
            name: 'a merge',
            path: 'note.md',
            contents: { 'note.md': 'from mac\nfrom phone' },
        },
        {
            name: 'a copy',
            path: 'image.png',
            contents: {
                'image.png': 'from mac',
                'image (Conflicted copy).png': 'from phone',
            },
        },
    ])('B18: saves and reports $name once when the answer of the server is lost', async ({ path, contents }) => {
        const { server } = createMemorySyncServer();
        const mac = createMemorySyncClient();
        const phone = createMemorySyncClient();
        let reportsCount = 0;
        const unreliableServer: SyncApi = {
            ...server,
            write: async (request) => {
                const answer = await server.write(request);

                if (request.change.type === 'file' && request.change.conflict !== null) {
                    reportsCount += 1;
                    throw new Error('No connection');
                }

                return answer;
            },
        };

        await syncVault(phone.device, server);
        mac.edit({
            path,
            text: 'from mac',
            modifiedAt: 1,
        });
        phone.edit({
            path,
            text: 'from phone',
            modifiedAt: 2,
        });
        await syncVault(mac.device, server);
        await syncVault(phone.device, unreliableServer);
        await syncVault(phone.device, unreliableServer);
        await syncVault(mac.device, server);

        const macContents = mac.getContents();
        const phoneContents = phone.getContents();

        expect(macContents).toEqual(contents);
        expect(phoneContents).toEqual(contents);
        expect(reportsCount).toBe(1);
    });
});

describe('the first sync of a device', () => {
    it.each([
        {
            name: 'C1: downloads everything to an empty vault',
            serverText: 'X',
            text: null,
            modifiedAt: 0,
            contents: { 'image.png': 'X' },
            actions: ['downloaded image.png'],
        },
        {
            name: 'C2: uploads everything to an empty server',
            serverText: null,
            text: 'X',
            modifiedAt: 1,
            contents: { 'image.png': 'X' },
            actions: ['uploaded image.png'],
        },
        {
            name: 'C3: sends nothing for equal files',
            serverText: 'X',
            text: 'X',
            modifiedAt: 9,
            contents: { 'image.png': 'X' },
            actions: [],
        },
        {
            name: 'C4: takes a newer server version without a copy',
            serverText: 'X',
            text: 'Y',
            modifiedAt: 1,
            contents: { 'image.png': 'X' },
            actions: ['downloaded image.png'],
        },
        {
            name: 'C5: keeps a newer local version without a copy',
            serverText: 'X',
            text: 'Y',
            modifiedAt: 9,
            contents: { 'image.png': 'Y' },
            actions: ['uploaded image.png'],
        },
    ])('$name', async ({
        serverText, text, modifiedAt, contents, actions,
    }) => {
        const { server } = createMemorySyncServer();
        const mac = createMemorySyncClient();
        const phone = createMemorySyncClient();

        if (serverText !== null) {
            mac.edit({
                path: 'image.png',
                text: serverText,
                modifiedAt: 5,
            });
        }

        if (text !== null) {
            phone.edit({
                path: 'image.png',
                text,
                modifiedAt,
            });
        }

        await syncVault(mac.device, server);
        await syncVault(phone.device, server);

        const phoneActions = phone.takeActions();
        const phoneContents = phone.getContents();

        expect(phoneActions).toEqual(actions);
        expect(phoneContents).toEqual(contents);
    });

    it.each([
        'note.md',
        SETTINGS_PATH,
    ])('C4: does not merge %s', async (path) => {
        const { server } = createMemorySyncServer();
        const mac = createMemorySyncClient();
        const phone = createMemorySyncClient();

        mac.edit({
            path,
            text: '{"size":1}',
            modifiedAt: 5,
        });
        phone.edit({
            path,
            text: '{"theme":"dark"}',
            modifiedAt: 1,
        });
        await syncVault(mac.device, server);
        await syncVault(phone.device, server);

        const contents = phone.getContents();

        expect(contents[path]).toBe('{"size":1}');
    });

    it.each([
        SETTINGS_PATH,
        '.obsidian/plugins/another-plugin/main.js',
    ])('C5a: takes the server version of %s, also when the local one is newer', async (path) => {
        const { server } = createMemorySyncServer();
        const mac = createMemorySyncClient();
        const phone = createMemorySyncClient();

        mac.edit({
            path,
            text: '{"theme":"dark"}',
            modifiedAt: 1,
        });
        phone.edit({
            path,
            text: '{}',
            modifiedAt: 9,
        });
        await syncVault(mac.device, server);
        await syncVault(phone.device, server);

        const actions = phone.takeActions();
        const contents = phone.getContents();

        expect(actions).toEqual([`downloaded ${path}`]);
        expect(contents[path]).toBe('{"theme":"dark"}');
    });

    it('C6: uploads a file that the server has as deleted', async () => {
        const { server, mac } = await createNoteConflict();
        const tablet = createMemorySyncClient();

        mac.remove('note.md');
        await syncVault(mac.device, server);
        tablet.edit({
            path: 'note.md',
            text: 'from tablet',
            modifiedAt: 1,
        });
        await syncVault(tablet.device, server);

        const actions = tablet.takeActions();

        expect(actions).toEqual(['uploaded note.md']);
    });

    it('C7: is still a first sync after an interruption', async () => {
        const { server, mac } = await createNoteConflict();
        const tablet = createMemorySyncClient();

        mac.edit({
            path: 'image.png',
            text: 'from mac',
            modifiedAt: 5,
        });
        await syncVault(mac.device, server);
        tablet.edit({
            path: 'image.png',
            text: 'from tablet',
            modifiedAt: 9,
        });
        await syncVault(tablet.device, {
            ...server,
            write: () => Promise.reject(new Error('No connection')),
        });
        await syncVault(tablet.device, server);

        const actions = tablet.takeActions();
        const contents = tablet.getContents();

        expect(actions).toEqual([
            'failed image.png',
            'downloaded note.md',
            'uploaded image.png',
        ]);
        expect(contents).toEqual({
            'image.png': 'from tablet',
            'note.md': 'one\ntwo\nthree',
        });
    });
});
