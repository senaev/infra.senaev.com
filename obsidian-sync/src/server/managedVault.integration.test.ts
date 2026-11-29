import { readFile } from 'node:fs/promises';

import { completeOperation, awaitOperation } from 'senaev-utils/src/operations/testing/completeOperation';
import {
    afterEach, describe, expect, it, vi,
} from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';

import { createTestVault, type TestVault } from '../vault-tools/createTestVault';
import { VAULT_TOOLS } from '../vault-tools/vaultTools';
import { logger } from '../logger';

import { registerVaultToolRoutes } from './registerVaultToolRoutes';

let vault: TestVault;
let server: FastifyInstance;

afterEach(async () => {
    await server?.close();
    vi.restoreAllMocks();
    vi.useRealTimers();
    await vault?.remove();
});

const DAILY_NOTE = 'periodic/day/2026-11-18.md';

async function setup() {
    vault = await createTestVault({ 'Note.md': '# Note\n' });
    server = Fastify({
        loggerInstance: logger,
    });
    registerVaultToolRoutes(server, vault.config);
    await server.ready();
}

async function call(tool: string, body: Record<string, unknown> = {}) {
    const reply = await server.inject({
        method: 'POST',
        url: `/vault/${tool}`,
        payload: body,
    });

    return reply.json();
}

function terminal(id: string) {
    return awaitOperation(id, (args) => {
        return call('operation_result', args);
    });
}

/** Even small worker-backed calls may outlive observation on a busy runner. */
async function completed(tool: string, args: Record<string, unknown> = {}) {
    const callResult = await call(tool, args);

    return completeOperation(callResult, (input) => {
        return call('operation_result', input);
    });
}

function blockSearch() {
    let release = () => {};
    let started = () => {};
    let activeSignal: AbortSignal | undefined;
    const ready = new Promise<void>((resolve) => {
        started = resolve;
    });
    const spy = vi.spyOn(VAULT_TOOLS, 'search').mockImplementation(async (_config, _input, execution) => {
        const signal = execution?.signal;

        activeSignal = signal;

        await new Promise<void>((resolve) => {
            release = resolve;
            signal?.addEventListener('abort', () => {
                return resolve();
            }, { once: true });
            started();
        });
        execution?.throwIfAborted();

        return { released: true };
    });

    return {
        ready,
        spy,
        release: () => {
            return release();
        },
        signal: () => {
            return activeSignal;
        },
    };
}

describe('managed vault routes', { timeout: 60000 }, () => {
    it.each([
        'queued',
        'parallel',
    ] as const)('runs every real domain handler through the %s manager and retains its result', async (executionPolicy) => {
        await setup();
        const requests: [string, Record<string, unknown>][] = [
            [
                'list',
                {},
            ],
            [
                'search',
                { queries: ['Note'] },
            ],
            [
                'read',
                { paths: ['Note.md'] },
            ],
            [
                'links',
                { path: 'Note.md' },
            ],
            [
                'create',
                {
                    path: 'New.md',
                    content: 'new',
                },
            ],
            [
                'diary_append',
                {
                    records: [
                        {
                            date: '2026-11-18',
                            text: 'record',
                        },
                    ],
                },
            ],
        ];
        const original = await completed('read', { paths: ['Note.md'] });

        requests.push([
            'patch',
            {
                path: 'Note.md',
                expectedHash: original.notes[0].hash,
                operations: [
                    {
                        type: 'append',
                        text: 'append',
                    },
                ],
            },
        ]);
        requests.push([
            'move',
            {
                path: 'New.md',
                newPath: 'Moved.md',
            },
        ]);
        for (const [
            tool,
            input,
        ] of requests) {
            const args = {
                ...input,
                executionPolicy,
                requestId: `${executionPolicy}-${tool}`,
            };
            const first = await completed(tool, args);

            expect(first.operation).toMatchObject({
                tool,
                backend: 'obsidian',
                state: 'completed',
                executionPolicy,
            });
            const completedResult = await completed(tool, args);

            expect(completedResult).toEqual(first);
            const retained = await call('operation_result', { id: first.operation.id });
            const {
                status: _status, operation: _operation, ...result
            } = first;

            expect(retained.result).toEqual(result);
            expect((await call(tool, {
                ...args,
                executionPolicy: executionPolicy === 'queued' ? 'parallel' : 'queued',
            })).code).toBe('conflict');
        }
    });

    it('retains real mutations, retries diary append once, and detects policy conflicts', async () => {
        await setup();
        const args = {
            records: [
                {
                    date: '2026-11-18',
                    text: 'One record.',
                },
            ],
            requestId: 'diary-retry',
            executionPolicy: 'parallel',
        };
        const first = await completed('diary_append', args);
        const again = await completed('diary_append', args);

        expect(first.operation).toMatchObject({
            backend: 'obsidian',
            state: 'completed',
            changedPaths: [
                'periodic',
                DAILY_NOTE,
            ],
        });
        expect(again).toEqual(first);
        const filePath = vault.path(DAILY_NOTE);
        const matchResult = (await readFile(filePath, 'utf8')).match(/One record\./g);

        expect(matchResult).toHaveLength(1);
        const callResult = await call('diary_append', {
            ...args,
            executionPolicy: 'queued',
        });

        expect(callResult).toMatchObject({ code: 'conflict' });
        const callResult2 = await call('operation_result', { id: first.operation.id });

        expect(callResult2).toMatchObject({
            result: {
                notes: [
                    {
                        path: DAILY_NOTE,
                        created: true,
                        records: 1,
                        diff: first.notes[0].diff,
                    },
                ],
            },
        });
        const created = await completed('create', {
            path: 'New',
            content: 'hello',
            executionPolicy: 'queued',
        });

        expect(created.operation).toMatchObject({
            state: 'completed',
            changedPaths: ['New.md'],
        });
        const read = await completed('read', {
            paths: ['New.md'],
            executionPolicy: 'parallel',
        });
        const patched = await completed('patch', {
            path: 'New.md',
            expectedHash: read.notes[0].hash,
            operations: [
                {
                    type: 'replace',
                    find: 'hello',
                    replace: 'goodbye',
                },
            ],
        });

        expect(patched.operation.state).toBe('completed');
        expect((await call('patch', {
            path: 'New.md',
            expectedHash: read.notes[0].hash,
            operations: [
                {
                    type: 'append',
                    text: 'stale',
                },
            ],
        })).code).toBe('conflict');
        const moved = await completed('move', {
            path: 'New.md',
            newPath: 'Moved.md',
        });

        expect(moved.operation).toMatchObject({
            state: 'completed',
            changedPaths: [
                'Moved.md',
                'New.md',
            ],
        });
    });

    it('uses one FIFO, runs parallel independently and never invokes cancelled queued work', async () => {
        await setup();
        const blocked = blockSearch();
        const runningReply = call('search', {
            queries: ['held'],
            timeoutSeconds: 30,
        });

        await blocked.ready;
        const queued = await call('create', { path: 'Never.md' });
        const next = await call('list');

        expect(queued.operation).toMatchObject({
            state: 'queued',
            startedAt: null,
        });
        expect(next.operation.state).toBe('queued');
        expect((await call('list', { executionPolicy: 'parallel' })).operation.state).toBe('completed');
        expect((await call('operation_status', { id: next.operation.id })).operation.state).toBe('queued');
        await call('operation_cancel', { id: queued.operation.id });
        blocked.release();
        await runningReply;
        expect((await terminal(next.operation.id)).operation.state).toBe('completed');
        expect((await terminal(queued.operation.id)).operation.changedPaths).toEqual([]);
        const neverPath = vault.path('Never.md');
        const neverRead = readFile(neverPath);

        await expect(neverRead).rejects.toMatchObject({ code: 'ENOENT' });
    });

    it('returns a handle after observation, rejects bad cancel inputs and releases running work', async () => {
        await setup();
        vi.useFakeTimers({
            toFake: [
                'setTimeout',
                'clearTimeout',
                'Date',
                'performance',
            ],
        });
        const blocked = blockSearch();
        const pending = call('search', {
            queries: ['held'],
            timeoutSeconds: 30,
        });

        await blocked.ready;
        await vi.advanceTimersByTimeAsync(5000);
        const running = await pending;

        expect(running.operation.state).toBe('running');
        expect((await call('operation_cancel', {
            id: running.operation.id,
            cursor: -1,
        })).code).toBe('invalid_arguments');
        expect((await call('operation_status', { id: running.operation.id })).operation.state).toBe('running');
        await call('operation_cancel', { id: running.operation.id });
        expect((await terminal(running.operation.id)).operation.state).toBe('cancelled');
        expect((await call('list')).operation.state).toBe('completed');
        expect(blocked.spy).toHaveBeenCalledTimes(1);
    });

    it('enforces execution timeout without polling and closes running work', async () => {
        await setup();
        vi.useFakeTimers({
            toFake: [
                'setTimeout',
                'clearTimeout',
                'Date',
                'performance',
            ],
        });
        const blocked = blockSearch();
        const timingOut = call('search', {
            queries: ['held'],
            timeoutSeconds: 1,
            executionPolicy: 'parallel',
        });

        await blocked.ready;
        await vi.advanceTimersByTimeAsync(1000);
        const timed = await timingOut;

        expect(timed.operation.state).toBe('timed_out');
        const pending = call('search', {
            queries: ['held'],
            timeoutSeconds: 30,
            executionPolicy: 'parallel',
        });

        await vi.waitFor(() => {
            return expect(blocked.spy).toHaveBeenCalledTimes(2);
        });
        await vi.advanceTimersByTimeAsync(5000);
        const running = await pending;

        await server.close();
        expect(running.operation.state).toBe('running');
        expect(blocked.signal()?.aborted).toBe(true);
    });
});

describe('managed file lifecycle', () => {
    it('retains upload results and deduplicates retries before move and trash', async () => {
        await setup();
        const bytes = Buffer.from([
            0,
            1,
            255,
        ]);
        const fetchMock = vi.fn().mockImplementation(() => {
            return Promise.resolve(new Response(bytes));
        });

        vi.stubGlobal('fetch', fetchMock);
        try {
            const args = {
                path: 'files/receipt.pdf',
                file: {
                    file_id: 'file_receipt',
                    download_url: 'https://files.oaiusercontent.com/receipt',
                },
                requestId: 'receipt-upload',
            };
            const first = await completed('upload', args);
            const second = await completed('upload', args);

            expect(first).toMatchObject({
                status: 'ok',
                path: args.path,
                size: 3,
            });
            expect(second).toMatchObject({
                status: 'ok',
                path: args.path,
                hash: first.hash,
            });
            expect(fetchMock).toHaveBeenCalledTimes(1);
            const filePath = vault.path(args.path);
            const fileContents = await readFile(filePath);

            expect(fileContents).toEqual(bytes);
            const completedResult2 = await completed('read', { paths: [args.path] });

            expect(completedResult2).toMatchObject({
                notes: [
                    {
                        path: args.path,
                        hash: first.hash,
                        binary: true,
                    },
                ],
            });
            const completedResult = await completed('move', {
                path: args.path,
                newPath: 'files/moved.pdf',
            });

            expect(completedResult).toMatchObject({
                status: 'ok',
                newPath: 'files/moved.pdf',
            });
            const deleted = await completed('delete', {
                path: 'files/moved.pdf',
                expectedHash: first.hash,
            });

            expect(deleted).toMatchObject({
                status: 'ok',
                path: 'files/moved.pdf',
            });
            const filePath2 = vault.path(deleted.trashPath as string);
            const fileContents2 = await readFile(filePath2);

            expect(fileContents2).toEqual(bytes);
        } finally {
            vi.unstubAllGlobals();
        }
    });
});
