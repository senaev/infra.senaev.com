import {
    readFile, rm, stat, writeFile,
} from 'node:fs/promises';

import Fastify, { type FastifyInstance } from 'fastify';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { hashContent } from 'senaev-utils/src/files/contentHash';
import type {
    SyncChanges, SyncConflictReport, SyncVersion, SyncWriteResponse,
} from 'senaev-utils/src/obsidianSync/SyncApi';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';
import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { checkDisk, type DiskCheckType } from '../sync-server/checkDisk';
import type { DiskDifference } from '../sync-server/findDiskDifferences';
import { ServerIndex } from '../sync-server/ServerIndex';
import { createSyncMetrics, type SyncMetrics } from '../sync-server/syncMetrics';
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

const AUTHORIZATION = { authorization: 'Bearer secret' };

describe('GET /obsidian-sync/changes and /obsidian-sync/wait-for-next-change', () => {
    let server: FastifyInstance;
    let index: ServerIndex;
    let metrics: SyncMetrics;

    function saveFolder(path: string): void {
        index.saveChanges([
            {
                path,
                entry: { type: 'folder' },
            },
        ]);
    }

    function get(name: 'changes' | 'wait-for-next-change', query: Record<string, string>) {
        return server.inject({
            method: 'GET',
            url: `/obsidian-sync/${name}`,
            query,
            headers: AUTHORIZATION,
        });
    }

    /** Waits as a device that knows everything, and tells if the answer has come. */
    async function startWaiting() {
        const { stateId, version } = index.getLastChange();
        const onAnswer = vi.fn();
        const answer = get('wait-for-next-change', {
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
        mocks.warn.mockClear();
        index = new ServerIndex(':memory:');
        saveFolder('a');
        saveFolder('b');
        metrics = createSyncMetrics();
        server = Fastify();
        registerSyncRoutes(server, {
            token: 'secret',
            index,
            files: createTestVaultStore('/vault').createFileManagerForSource('sync'),
            metrics,
        });
        await server.ready();
    });

    afterEach(async () => {
        await server.close();
        index.close();
        vi.useRealTimers();
    });

    it('answers a new device at once with every path, and logs each of them', async () => {
        const response = await get('changes', { device: 'Телефон' });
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

    it('lists the changes after the version of the device', async () => {
        const { stateId } = index.getLastChange();
        const response = await get('changes', {
            device: 'phone',
            stateId,
            since: '1',
        });
        const { changes } = response.json<SyncChanges>();
        const paths = changes.map(({ path }) => path);

        expect(paths).toEqual(['b']);
    });

    it.each([
        {
            name: 'an older version',
            createKnown: () => {
                return {
                    stateId: index.getLastChange().stateId,
                    since: '1',
                };
            },
        },
        {
            name: 'another state ID',
            createKnown: () => {
                return {
                    stateId: 'another',
                    since: '2',
                };
            },
        },
    ])('does not wait when the device has $name', async ({ createKnown }) => {
        const known = createKnown();
        const response = await get('wait-for-next-change', {
            device: 'phone',
            ...known,
        });

        expect(response.statusCode).toBe(200);
    });

    it.each([
        {
            name: 'the next change',
            change: () => saveFolder('c'),
        },
        {
            name: 'a new state ID',
            change: () => index.forgetLostPaths(['a']),
        },
    ])('waits for $name', async ({ change }) => {
        const { answer, onAnswer } = await startWaiting();

        expect(onAnswer).not.toHaveBeenCalled();
        change();

        const response = await answer;

        expect(response.statusCode).toBe(200);
    });

    it('waits for 25 seconds at most', async () => {
        const { answer, onAnswer } = await startWaiting();

        expect(onAnswer).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);

        const response = await answer;

        expect(response.statusCode).toBe(200);
        expect(mocks.info).not.toHaveBeenCalled();
    });

    it('does not hold back the server that closes', async () => {
        const { answer } = await startWaiting();

        await server.close();

        const response = await answer;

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
        const changes = await get('changes', query);
        const nextChange = await get('wait-for-next-change', query);

        expect(changes.statusCode).toBe(400);
        expect(nextChange.statusCode).toBe(400);
    });

    it('does not wait for the next change of a device that knows nothing yet', async () => {
        const response = await get('wait-for-next-change', { device: 'phone' });

        expect(response.statusCode).toBe(400);
    });

    it.each([
        {
            origin: 'app://obsidian.md',
            allowedOrigin: 'app://obsidian.md',
        },
        {
            origin: 'http://localhost',
            allowedOrigin: 'http://localhost',
        },
        {
            origin: 'https://example.com',
            allowedOrigin: undefined,
        },
    ])('lets only the pages of Obsidian read an answer: $origin', async ({ origin, allowedOrigin }) => {
        const response = await server.inject({
            method: 'GET',
            url: '/obsidian-sync/changes?device=phone',
            headers: { origin },
        });

        expect(response.headers['access-control-allow-origin']).toBe(allowedOrigin);
    });

    it.each<{
        method: 'GET' | 'PUT' | 'DELETE';
        url: string;
        headers: Record<string, string>;
    }>([
        {
            method: 'GET',
            url: 'changes',
            headers: {},
        },
        {
            method: 'GET',
            url: 'wait-for-next-change',
            headers: {},
        },
        {
            method: 'GET',
            url: 'files',
            headers: {},
        },
        {
            method: 'PUT',
            url: 'files',
            headers: {},
        },
        {
            method: 'DELETE',
            url: 'files',
            headers: {},
        },
        {
            method: 'PUT',
            url: 'folders',
            headers: {},
        },
        {
            method: 'GET',
            url: 'changes',
            headers: { authorization: 'Bearer wrong' },
        },
    ])('refuses $method $url without the right token: $headers', async ({
        method, url, headers,
    }) => {
        const response = await server.inject({
            method,
            url: `/obsidian-sync/${url}?device=phone`,
            headers,
        });
        const answer: unknown = response.json();
        const text = await metrics.render();

        expect(response.statusCode).toBe(401);
        expect(answer).toEqual({
            status: 'error',
            message: 'The sync token is wrong',
        });
        expect(text).toContain('obsidian_sync_wrong_tokens_total 1');
        expect(mocks.warn.mock.calls).toEqual([
            [
                { method },
                '⛔ Rejected a sync request with a wrong token',
            ],
        ]);
    });

    it.each([
        'PUT',
        'DELETE',
    ])('lets Obsidian send a change: %s', async (method) => {
        const response = await server.inject({
            method: 'OPTIONS',
            url: '/obsidian-sync/files?device=phone',
            headers: {
                origin: 'app://obsidian.md',
                'access-control-request-method': method,
                'access-control-request-headers': 'content-type',
            },
        });

        expect(response.statusCode).toBe(204);
        expect(response.headers['access-control-allow-methods']).toContain(method);
        expect(response.headers['access-control-allow-headers']).toBe('content-type');
    });
});

describe('/obsidian-sync/files', () => {
    const hash = hashContent('text');
    let vault: TestVault;
    let index: ServerIndex;
    let files: VaultFileManager;
    let metrics: SyncMetrics;
    let server: FastifyInstance;

    function check(type: DiskCheckType): Promise<DiskDifference[]> {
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
            headers: {
                ...AUTHORIZATION,
                'content-type': 'application/octet-stream',
            },
            body,
        });
    }

    function sendPath({
        method, url, path, replacedVersion,
    }: {
        method: 'PUT' | 'DELETE';
        url: string;
        path: RelativePath;
        replacedVersion: SyncVersion;
    }) {
        return server.inject({
            method,
            url,
            query: {
                device: 'phone',
                path,
                stateId: index.getLastChange().stateId,
                replacedVersion: String(replacedVersion),
            },
            headers: AUTHORIZATION,
        });
    }

    /** As a device that knows the last version. */
    function createFolder(path: RelativePath) {
        return sendPath({
            method: 'PUT',
            url: '/obsidian-sync/folders',
            path,
            replacedVersion: index.getRow(path)?.version ?? 0,
        });
    }

    /** As a device that knows the last version. */
    function remove(path: RelativePath) {
        return sendPath({
            method: 'DELETE',
            url: '/obsidian-sync/files',
            path,
            replacedVersion: index.getRow(path)?.version ?? 0,
        });
    }

    async function getTypeOnDisk(path: RelativePath): Promise<'file' | 'folder' | 'nothing'> {
        const absolutePath = vault.path(path);
        const stats = await stat(absolutePath).catch(() => null);

        if (stats === null) {
            return 'nothing';
        }

        return stats.isDirectory() ? 'folder' : 'file';
    }

    function get(query: Record<string, string>) {
        return server.inject({
            method: 'GET',
            url: '/obsidian-sync/files',
            query,
            headers: AUTHORIZATION,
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
        metrics = createSyncMetrics();
        server = Fastify();
        registerSyncRoutes(server, {
            token: 'secret',
            index,
            files,
            metrics,
        });
        mocks.info.mockClear();
        mocks.warn.mockClear();
    });

    afterEach(async () => {
        await server.close();
        index.close();
        await vault.remove();
        vi.useRealTimers();
    });

    it('counts the requests by device, action and result, without file paths', async () => {
        await createFolder('folder');
        await remove('folder');
        await put({}, 'new');
        await put({}, 'late');
        await put({ path: '../private.md' }, 'text');
        await get({
            device: 'laptop',
            hash: hashContent('unknown'),
        });

        const text = await metrics.render();
        const lines = text.split('\n').filter((line) => line.startsWith('obsidian_sync_requests_total'));

        expect(lines).toEqual([
            'obsidian_sync_requests_total{device="phone",action="create_folder",result="done"} 1',
            'obsidian_sync_requests_total{device="phone",action="delete",result="done"} 1',
            'obsidian_sync_requests_total{device="phone",action="upload",result="done"} 1',
            'obsidian_sync_requests_total{device="phone",action="upload",result="outdated"} 1',
            'obsidian_sync_requests_total{device="phone",action="upload",result="failed"} 1',
            'obsidian_sync_requests_total{device="laptop",action="download",result="failed"} 1',
        ]);
        expect(text).not.toContain('private');
    });

    it('measures the time from the edit of a file to its download, and knows the last contact', async () => {
        await put({ modifiedAt: '1700000000000' }, 'new');
        vi.setSystemTime(1_700_000_003_000);
        await server.inject({
            method: 'GET',
            url: '/obsidian-sync/changes',
            query: { device: 'laptop' },
            headers: AUTHORIZATION,
        });
        await get({
            device: 'laptop',
            hash: hashContent('new'),
        });

        const text = await metrics.render();
        const lines = text.split('\n');
        const expectedLines = expect.arrayContaining([
            'obsidian_sync_last_contact_timestamp_seconds{device="laptop"} 1700000003',
            'obsidian_sync_delivery_seconds_bucket{le="2",device="laptop"} 0',
            'obsidian_sync_delivery_seconds_bucket{le="5",device="laptop"} 1',
            'obsidian_sync_requests_total{device="laptop",action="download",result="done"} 1',
        ]);

        expect(lines).toEqual(expectedLines);
    });

    it.each<{ result: SyncConflictReport['result']; keptTwice: boolean }>([
        {
            result: {
                type: 'merged_texts',
                linesKeptTwice: 0,
            },
            keptTwice: false,
        },
        {
            result: {
                type: 'merged_texts',
                linesKeptTwice: 3,
            },
            keptTwice: true,
        },
        {
            result: {
                type: 'merged_settings',
                keysWithLostLocalValue: ['color'],
            },
            keptTwice: false,
        },
        {
            result: {
                type: 'conflicted_copy',
                originalPath: 'other.md',
            },
            keptTwice: true,
        },
    ])('counts the conflict $result as kept twice: $keptTwice', async ({ result, keptTwice }) => {
        const report: SyncConflictReport = {
            lastSyncedHash: null,
            localHash: null,
            serverHash: null,
            result,
        };

        await put({ conflict: JSON.stringify(report) }, 'new');

        const text = await metrics.render();

        expect(text).toContain(`\nobsidian_sync_conflicts_total{device="phone",type="${result.type}",kept_twice="${keptTwice}"} 1\n`);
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

    it.each<{ result: SyncConflictReport['result']; path: RelativePath; replacedVersion: string }>([
        {
            result: {
                type: 'merged_texts',
                linesKeptTwice: 2,
            },
            path: 'note.md',
            replacedVersion: '1',
        },
        {
            result: {
                type: 'merged_settings',
                keysWithLostLocalValue: ['color'],
            },
            path: 'note.md',
            replacedVersion: '1',
        },
        {
            result: {
                type: 'conflicted_copy',
                originalPath: 'note.md',
            },
            path: 'note (Conflicted copy).md',
            replacedVersion: '0',
        },
    ])('logs a conflict with $result.type, with the hashes of all versions', async ({
        result, path, replacedVersion,
    }) => {
        const report: SyncConflictReport = {
            lastSyncedHash: null,
            localHash: hashContent('local'),
            serverHash: hashContent('server'),
            result,
        };
        const response = await put({
            path,
            replacedVersion,
            conflict: JSON.stringify(report),
        }, 'new');
        const row = index.getRow(path);

        expect(response.statusCode).toBe(200);
        expect(row?.entry).toMatchObject({ hash: hashContent('new') });
        expect(mocks.info).toHaveBeenLastCalledWith({
            device: 'phone',
            ...row,
            conflict: report,
        }, '🔀 Conflict resolved by a device');
    });

    it('does not log a conflict when the upload is outdated, because the device sends it again', async () => {
        const response = await put({
            replacedVersion: '0',
            conflict: JSON.stringify({
                lastSyncedHash: null,
                localHash: null,
                serverHash: null,
                result: {
                    type: 'merged_texts',
                    linesKeptTwice: 0,
                },
            }),
        }, 'new');
        const messages = mocks.info.mock.calls.map(([
            , message,
        ]) => message as string);

        expect(response.statusCode).toBe(409);
        expect(messages).toEqual(['⛔ Rejected a change from a device: it has not seen the last version']);
    });

    it.each([
        'text',
        '{}',
        '{"lastSyncedHash":null,"localHash":null,"serverHash":null,"result":{"type":"merged_texts"}}',
        '{"lastSyncedHash":null,"localHash":null,"serverHash":null,"result":{"type":"merged_settings","keysWithLostLocalValue":[1]}}',
        '{"lastSyncedHash":null,"localHash":null,"serverHash":null,"result":{"type":"conflicted_copy"}}',
        '{"localHash":null,"serverHash":null,"result":{"type":"merged_texts","linesKeptTwice":1}}',
        '{"lastSyncedHash":null,"localHash":null,"result":{"type":"merged_texts","linesKeptTwice":1}}',
    ])('refuses the wrong report %s', async (conflict) => {
        const response = await put({ conflict }, 'new');
        const { version } = index.getLastChange();

        expect(response.statusCode).toBe(400);
        expect(version).toBe(1);
    });

    it('deletes a file, and logs it', async () => {
        const { stateId } = index.getLastChange();
        const response = await remove('note.md');
        const result = response.json<SyncWriteResponse>();
        const type = await getTypeOnDisk('note.md');

        expect(response.statusCode).toBe(200);
        expect(result).toEqual({
            result: 'saved',
            version: 2,
        });
        expect(type).toBe('nothing');
        expect(mocks.info).toHaveBeenLastCalledWith({
            device: 'phone',
            path: 'note.md',
            stateId,
            replacedVersion: 1,
            version: 2,
            entry: { type: 'deleted' },
        }, '🗑️ Deleted by a device');
    });

    it('does not delete a file with a newer version', async () => {
        const response = await sendPath({
            method: 'DELETE',
            url: '/obsidian-sync/files',
            path: 'note.md',
            replacedVersion: 0,
        });
        const result = response.json<SyncWriteResponse>();
        const contents = await readContents('note.md');

        expect(response.statusCode).toBe(409);
        expect(result).toEqual({ result: 'outdated' });
        expect(contents).toBe('text');
    });

    it('does not delete a file with a change that the index does not know yet', async () => {
        await writeByOb('note.md');

        const response = await remove('note.md');
        const contents = await readContents('note.md');
        const { version } = index.getLastChange();

        expect(response.statusCode).toBe(409);
        expect(contents).toBe('by ob');
        expect(version).toBe(1);
    });

    it('creates and deletes a folder, also one of the settings', async () => {
        const path = '.obsidian/plugins/calendar';
        const created = await createFolder(path);
        const typeAfterCreate = await getTypeOnDisk(path);
        const deleted = await remove(path);
        const typeAfterDelete = await getTypeOnDisk(path);
        const entry = index.getRow(path)?.entry;

        expect(created.statusCode).toBe(200);
        expect(typeAfterCreate).toBe('folder');
        expect(deleted.statusCode).toBe(200);
        expect(typeAfterDelete).toBe('nothing');
        expect(entry).toEqual({ type: 'deleted' });
    });

    it('changes nothing for a folder that is there already', async () => {
        await createFolder('folder');

        const before = index.getLastChange();
        const response = await createFolder('folder');
        const after = index.getLastChange();

        expect(response.statusCode).toBe(200);
        expect(after).toEqual(before);
    });

    it('keeps a folder with a file that the device has not seen, until the file is deleted', async () => {
        await createFolder('folder');
        await put({
            path: 'folder/new.md',
            replacedVersion: '0',
        }, 'new');

        const refused = await remove('folder');
        const refusedResult = refused.json<SyncWriteResponse>();

        await remove('folder/new.md');

        const deleted = await remove('folder');
        const type = await getTypeOnDisk('folder');

        expect(refused.statusCode).toBe(409);
        expect(refusedResult).toEqual({ result: 'outdated' });
        expect(deleted.statusCode).toBe(200);
        expect(type).toBe('nothing');
    });

    it('replaces a file with a folder, and a folder with a file', async () => {
        const folderResponse = await createFolder('note.md');
        const typeAfterFolder = await getTypeOnDisk('note.md');
        const version = String(index.getRow('note.md')?.version);
        const fileResponse = await put({ replacedVersion: version }, 'new');
        const contents = await readContents('note.md');

        expect(folderResponse.statusCode).toBe(200);
        expect(typeAfterFolder).toBe('folder');
        expect(fileResponse.statusCode).toBe(200);
        expect(contents).toBe('new');
    });

    it.each([
        {
            name: 'a folder that does not sync',
            url: '/obsidian-sync/folders',
            method: 'PUT' as const,
            path: '.git',
        },
        {
            name: 'a deletion of a file that does not sync',
            url: '/obsidian-sync/files',
            method: 'DELETE' as const,
            path: '.obsidian/workspace.json',
        },
        {
            name: 'a folder without a path',
            url: '/obsidian-sync/folders',
            method: 'PUT' as const,
            path: '',
        },
        {
            name: 'a deletion without a path',
            url: '/obsidian-sync/files',
            method: 'DELETE' as const,
            path: '',
        },
    ])('refuses $name', async ({
        url, method, path,
    }) => {
        const response = await sendPath({
            url,
            method,
            path,
            replacedVersion: 0,
        });
        const { version } = index.getLastChange();

        expect(response.statusCode).toBe(400);
        expect(version).toBe(1);
    });
});
