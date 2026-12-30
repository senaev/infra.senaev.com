import Fastify, { type FastifyInstance } from 'fastify';
import type { SyncChanges } from 'senaev-utils/src/obsidianSync/SyncApi';
import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { ServerIndex } from '../sync-server/ServerIndex';

import { registerSyncRoutes } from './registerSyncRoutes';

const mocks = vi.hoisted(() => {
    return { info: vi.fn() };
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
        registerSyncRoutes(server, index);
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
