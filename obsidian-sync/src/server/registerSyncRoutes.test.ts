import {
    readFile, rm, writeFile,
} from 'node:fs/promises';

import Fastify, { type FastifyInstance } from 'fastify';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { hashContent } from 'senaev-utils/src/files/contentHash';
import type { SyncChanges, SyncWriteResponse } from 'senaev-utils/src/obsidianSync/SyncApi';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';
import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { checkDisk, type DiskCheckType } from '../sync-server/checkDisk';
import { ServerIndex } from '../sync-server/ServerIndex';
import { createTestVaultStore } from '../vault-store/createTestVaultStore.test-util';
import type { VaultFileManager } from '../vault-store/VaultFileManager';
import { VaultStore } from '../vault-store/VaultStore';
import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';

import { registerSyncRoutes } from './registerSyncRoutes';

const mocks = vi.hoisted(() => {
    return {
        info: vi.fn(),
        warn: vi.fn(),
    };
});

vi.mock('../logger', () => {
    return { logger: mocks };
});

describe('GET /obsidian-sync/changes', () => {
    let server: FastifyInstance;
    let index: ServerIndex;

    function saveFolder(path: string): void {
        index.saveChanges([
            {
                path,
                entry: { type: 'folder' },
            },
        ]);
    }

    function get(query: Record<string, string>) {
        return server.inject({
            method: 'GET',
            url: '/obsidian-sync/changes',
            query,
        });
    }

    /** Asks as a device that knows everything, and tells if the answer has come. */
    async function startWaiting() {
        const { stateId, version } = index.getLastChange();
        const onAnswer = vi.fn();
        const answer = get({
            device: 'phone',
            stateId,
            since: String(version),
        }).then((response) => {
            onAnswer();

            return response;
        });

        await vi.advanceTimersByTimeAsync(24_999);

        return {
            answer,
            onAnswer,
        };
    }

    beforeEach(async () => {
        vi.useFakeTimers({
            toFake: [
                'setTimeout',
                'clearTimeout',
            ],
        });
        mocks.info.mockClear();
        index = new ServerIndex(':memory:');
        saveFolder('a');
        saveFolder('b');
        server = Fastify();
        registerSyncRoutes(server, {
            index,
            files: createTestVaultStore('/vault').createFileManagerForSource('sync'),
        });
        await server.ready();
    });

    afterEach(async () => {
        await server.close();
        index.close();
        vi.useRealTimers();
    });

    it('answers a new device at once with every path, and logs each of them', async () => {
        const response = await get({ device: 'Телефон' });
        const result = response.json<SyncChanges>();
        const expected = index.getChanges(null);

        expect(response.statusCode).toBe(200);
        expect(result).toEqual(expected);
        expect(result.changes).toHaveLength(2);

        const logs = mocks.info.mock.calls.map(([fields]) => fields);
        const expectedLogs = expected.changes.map((change) => {
            return {
                device: 'Телефон',
                ...change,
            };
        });

        expect(logs).toEqual(expectedLogs);
    });

    it('answers at once with the changes after the version of the device', async () => {
        const { stateId } = index.getLastChange();
        const response = await get({
            device: 'phone',
            stateId,
            since: '1',
        });
        const { changes } = response.json<SyncChanges>();
        const paths = changes.map(({ path }) => path);

        expect(paths).toEqual(['b']);
    });

    it('answers at once to a device with another state ID, also when there are no paths', async () => {
        index.forgetLostPaths([
            'a',
            'b',
        ]);

        const response = await get({
            device: 'phone',
            stateId: 'another',
            since: '2',
        });
        const result = response.json<SyncChanges>();
        const lastChange = index.getLastChange();

        expect(result).toEqual({
            lastChange,
            changes: [],
        });
    });

    it('waits for the next change when nothing is new', async () => {
        const { answer, onAnswer } = await startWaiting();

        expect(onAnswer).not.toHaveBeenCalled();
        saveFolder('c');

        const response = await answer;
        const { changes } = response.json<SyncChanges>();
        const paths = changes.map(({ path }) => path);

        expect(paths).toEqual(['c']);
    });

    it('waits also for a new state ID', async () => {
        const { answer } = await startWaiting();

        index.forgetLostPaths(['a']);

        const response = await answer;
        const { lastChange, changes } = response.json<SyncChanges>();
        const expected = index.getLastChange();
        const paths = changes.map(({ path }) => path);

        expect(lastChange).toEqual(expected);
        expect(paths).toEqual(['b']);
    });

    it('answers without changes and without a log after 25 seconds', async () => {
        const { answer, onAnswer } = await startWaiting();

        expect(onAnswer).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);

        const response = await answer;
        const result = response.json<SyncChanges>();
        const lastChange = index.getLastChange();

        expect(result).toEqual({
            lastChange,
            changes: [],
        });
        expect(mocks.info).not.toHaveBeenCalled();
    });

    it('does not hold back the server that closes', async () => {
        const { answer } = await startWaiting();

        await server.close();

        const response = await answer;
        const { changes } = response.json<SyncChanges>();

        expect(changes).toEqual([]);
        expect(response.headers.connection).toBe('close');
    });

    it.each([
        {
            name: 'no device',
            query: {},
        },
        {
            name: 'a state ID without a version',
            query: {
                device: 'phone',
                stateId: 'state',
            },
        },
        {
            name: 'a wrong version',
            query: {
                device: 'phone',
                stateId: 'state',
                since: '-1',
            },
        },
    ])('refuses $name', async ({ query }) => {
        const response = await get(query);

        expect(response.statusCode).toBe(400);
    });
});

describe('/obsidian-sync/files', () => {
    const hash = hashContent('text');
    let vault: TestVault;
    let index: ServerIndex;
    let files: VaultFileManager;
    let server: FastifyInstance;

    function check(type: DiskCheckType): Promise<void> {
        return checkDisk({
            type,
            index,
            files,
            execution: createCommandExecution(),
        });
    }

    function readContents(path: RelativePath): Promise<string> {
        const absolutePath = vault.path(path);

        return readFile(absolutePath, 'utf8');
    }

    /** As another program, so the index does not know about it. */
    function writeByOb(path: RelativePath): Promise<void> {
        const absolutePath = vault.path(path);

        return writeFile(absolutePath, 'by ob');
    }

    /** Sends the next version of `note.md`, with the changes of `query`. */
    function put(query: Record<string, string>, body: string) {
        return server.inject({
            method: 'PUT',
            url: '/obsidian-sync/files',
            query: {
                device: 'phone',
                path: 'note.md',
                stateId: index.getLastChange().stateId,
                replacedVersion: '1',
                createdAt: '1000',
                modifiedAt: '1700000000123',
                ...query,
            },
            headers: { 'content-type': 'application/octet-stream' },
            body,
        });
    }

    function get(query: Record<string, string>) {
        return server.inject({
            method: 'GET',
            url: '/obsidian-sync/files',
            query,
        });
    }

    beforeEach(async () => {
        vault = await createTestVault({ 'note.md': 'text' });
        index = new ServerIndex(':memory:');

        files = new VaultStore({
            root: vault.root,
            index,
        }).createFileManagerForSource('sync');
        await check('full');
        server = Fastify();
        registerSyncRoutes(server, {
            index,
            files,
        });
        mocks.info.mockClear();
        mocks.warn.mockClear();
    });

    afterEach(async () => {
        await server.close();
        index.close();
        await vault.remove();
    });

    it('sends the file with this hash, and logs the device and the file', async () => {
        const response = await get({
            device: 'phone',
            hash,
        });
        const row = index.getRow('note.md');

        expect(response.statusCode).toBe(200);
        expect(response.body).toBe('text');
        expect(mocks.info).toHaveBeenCalledWith({
            device: 'phone',
            ...row,
        }, '⬇️ Downloaded by a device');
    });

    it('never sends other contents than the asked ones', async () => {
        const notePath = vault.path('note.md');

        await writeFile(notePath, 'new!');

        const response = await get({
            device: 'phone',
            hash,
        });

        expect(response.statusCode).toBe(409);
        expect(mocks.info).not.toHaveBeenCalled();
        expect(mocks.warn).toHaveBeenCalledOnce();
    });

    it('answers 404 for a file that is gone from the disk', async () => {
        const notePath = vault.path('note.md');

        await rm(notePath);

        const response = await get({
            device: 'phone',
            hash,
        });

        expect(response.statusCode).toBe(404);
    });

    it('answers 404 for a hash that no file has', async () => {
        const response = await get({
            device: 'phone',
            hash: hashContent('other'),
        });

        expect(response.statusCode).toBe(404);
    });

    it.each([
        { hash },
        { device: 'phone' },
    ])('refuses a request with only %o', async (query) => {
        const response = await get(query);

        expect(response.statusCode).toBe(400);
    });

    it('saves the next version of a file with the times of the device, and logs it', async () => {
        const { stateId } = index.getLastChange();
        const response = await put({}, 'new');
        const result = response.json<SyncWriteResponse>();
        const contents = await readContents('note.md');
        const row = index.getRow('note.md');

        expect(response.statusCode).toBe(200);
        expect(result).toEqual({
            result: 'saved',
            version: 2,
        });
        expect(contents).toBe('new');
        expect(row).toEqual({
            path: 'note.md',
            version: 2,
            entry: {
                type: 'file',
                hash: hashContent('new'),
                size: 3,
                createdAt: 1000,
                modifiedAt: 1_700_000_000_123,
            },
        });
        expect(mocks.info).toHaveBeenLastCalledWith({
            device: 'phone',
            stateId,
            replacedVersion: 1,
            ...row,
        }, '⬆️ Uploaded by a device');

        // The disk must have the same time, otherwise it would look like a change by another program.
        await check('quick');
        const { version } = index.getLastChange();

        expect(version).toBe(2);
    });

    it.each([
        {
            name: 'in a new folder with Cyrillic letters',
            path: 'папка/new & 1.md',
            body: 'text',
        },
        {
            name: 'without contents',
            path: 'empty.md',
            body: '',
        },
        {
            name: 'over the usual limit of a request',
            path: 'large.png',
            body: 'a'.repeat(2 * 1024 * 1024),
        },
    ])('saves a new file $name', async ({ path, body }) => {
        const response = await put({
            path,
            replacedVersion: '0',
        }, body);
        const contents = await readContents(path);

        expect(response.statusCode).toBe(200);
        expect(contents).toBe(body);
    });

    it('saves a file again at the path of a deleted one', async () => {
        const notePath = vault.path('note.md');

        await rm(notePath);
        await check('quick');

        const response = await put({ replacedVersion: '2' }, 'new');
        const result = response.json<SyncWriteResponse>();

        expect(result).toEqual({
            result: 'saved',
            version: 3,
        });
    });

    it.each([
        {
            name: 'an older version',
            query: { replacedVersion: '0' },
        },
        {
            name: 'another state',
            query: { stateId: 'another' },
        },
    ])('changes nothing when the device knows $name', async ({ query }) => {
        const response = await put(query, 'new');
        const result = response.json<SyncWriteResponse>();
        const contents = await readContents('note.md');
        const { version } = index.getLastChange();

        expect(response.statusCode).toBe(409);
        expect(result).toEqual({ result: 'outdated' });
        expect(contents).toBe('text');
        expect(version).toBe(1);
    });

    it.each([
        {
            name: 'a changed file',
            query: {},
        },
        {
            name: 'a new file',
            query: {
                path: 'other.md',
                replacedVersion: '0',
            },
        },
    ])('does not overwrite $name on the disk that the index does not know yet', async ({ query }) => {
        await writeByOb('note.md');
        await writeByOb('other.md');

        const response = await put(query, 'new');
        const result = response.json<unknown>();
        const contents = await readContents('note.md');
        const otherContents = await readContents('other.md');

        expect(response.statusCode).toBe(409);
        expect(result).toMatchObject({ status: 'error' });
        expect(contents).toBe('by ob');
        expect(otherContents).toBe('by ob');
    });

    it('saves only one of two versions that are sent at the same time', async () => {
        const responses = await Promise.all([
            put({}, 'from phone'),
            put({}, 'from mac'),
        ]);
        const statusCodes = responses.map(({ statusCode }) => statusCode).sort();
        const { version } = index.getLastChange();

        expect(statusCodes).toEqual([
            200,
            409,
        ]);
        expect(version).toBe(2);
    });

    it.each([
        {
            name: 'no device',
            query: { device: '' },
        },
        {
            name: 'a wrong version',
            query: { replacedVersion: '-1' },
        },
        {
            name: 'a wrong time',
            query: { modifiedAt: 'today' },
        },
        {
            name: 'a path that does not sync',
            query: {
                path: '.obsidian/workspace.json',
                replacedVersion: '0',
            },
        },
        {
            name: 'a path outside the vault',
            query: {
                path: '../note.md',
                replacedVersion: '0',
            },
        },
        {
            name: 'another spelling of a path',
            query: {
                path: 'a//b.md',
                replacedVersion: '0',
            },
        },
    ])('refuses to save with $name', async ({ query }) => {
        const response = await put(query, 'new');
        const { version } = index.getLastChange();

        expect(response.statusCode).toBe(400);
        expect(version).toBe(1);
    });
});
