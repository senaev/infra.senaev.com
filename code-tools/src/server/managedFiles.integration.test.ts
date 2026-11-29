import { readFile } from 'node:fs/promises';

import { completeOperation } from 'senaev-utils/src/operations/testing/completeOperation';
import type { OperationLaunchReply, OperationObservation } from 'senaev-utils/src/operations/operationTypes';
import { hashContent } from 'senaev-utils/src/files/contentHash';
import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { CODE_TOOLS } from '../tools/codeTools';
import { createTestRepositories, type TestRepositories } from '../tools/createTestRepositories';

import { createTestCodeToolsServer, type TestCodeToolsServer } from './createTestCodeToolsServer';

type Reply = {
    status: string; code?: string;
    operation: { id: string; state: string; startedAt: number | null; changedPaths: string[]; timeoutSeconds: number };
    files?: { content: string; hash: string }[];
    hash?: string; result?: Record<string, unknown>; logs?: { text: string }[];
};

describe('all managed file tools', { timeout: 60000 }, () => {
    let repos: TestRepositories;
    let server: TestCodeToolsServer;

    beforeEach(async () => {
        repos = await createTestRepositories({ demo: { 'README.md': 'hello\nsecond\n' } });
        server = createTestCodeToolsServer(repos.config);
    });
    afterEach(async () => {
        await server.close();
        await repos.remove();
        vi.restoreAllMocks();
        vi.useRealTimers();
    });
    function call(tool: string, payload: Record<string, unknown> = {}) {
        return server.inject({
            method: 'POST',
            url: `/code/${tool}`,
            payload,
        });
    }

    async function completed(tool: string, payload: Record<string, unknown>) {
        const body = (await call(tool, payload)).json<OperationLaunchReply>();

        return await completeOperation(
            body,
            async (input) => {
                return (await call('operation_result', input)).json<OperationObservation>();
            }
        ) as unknown as Reply;
    }

    function args(tool: string, suffix: string): Record<string, unknown> {
        if (tool === 'write') {
            return {
                path: repos.path('demo', `${suffix}.md`),
                content: 'written\n',
            };
        }

        if (tool === 'patch') {
            return {
                path: repos.path('demo', 'README.md'),
                expectedHash: hashContent('hello\nsecond\n'),
                operations: [
                    {
                        find: 'hello',
                        replace: 'patched',
                    },
                ],
            };
        }

        return {
            paths: [repos.path('demo', 'README.md')],
            startLine: 2,
            lineCount: 1,
        };
    }

    it.each([
        'queued',
        'parallel',
    ])('retains results and deduplicates every new tool with %s', async (executionPolicy) => {
        for (const tool of [
            'read',
            'write',
            'patch',
        ]) {
            const payload = {
                ...args(tool, executionPolicy),
                executionPolicy,
                requestId: tool,
                timeoutSeconds: 10800,
            };
            const first = await completed(tool, payload);

            expect(first.operation).toMatchObject({
                state: 'completed',
                timeoutSeconds: 10800,
            });
            const completedResult = await completed(tool, payload);

            expect(completedResult).toEqual(first);
            const retained = (await call('operation_result', { id: first.operation.id })).json<Reply>();
            const {
                status: _status, operation: _operation, ...domain
            } = first;

            expect(retained.result).toEqual(domain);
            const body = (await call(tool, {
                ...payload,
                executionPolicy: executionPolicy === 'queued' ? 'parallel' : 'queued',
            })).json();

            expect(body)
                .toMatchObject({ code: 'conflict' });
            if (tool === 'read') {
                expect(first.files).toEqual([
                    expect.objectContaining({
                        content: 'second\n',
                        hash: hashContent('hello\nsecond\n'),
                    }),
                ]);
            } else {
                const changed = {
                    write: repos.path('demo', `${executionPolicy}.md`),
                    patch: repos.path('demo', 'README.md'),
                };

                expect(first.operation.changedPaths).toContain(changed[tool as keyof typeof changed]);
            }
        }
    });

    it('queues all three tools, cancels without executing and runs parallel work while FIFO is blocked', async () => {
        let entered: () => void = () => {
            return undefined;
        };
        const started = new Promise<void>((resolve) => {
            entered = resolve;
        });

        vi.spyOn(CODE_TOOLS, 'list').mockImplementation((_config, _input, execution) => {
            return new Promise((resolve) => {
                execution?.signal.addEventListener('abort', () => {
                    return resolve({ entries: [] });
                }, { once: true });
                entered();
            });
        });
        const active = call('list', { folder: repos.root });

        await started;
        const discovery = (await call('operations')).json<{ operations: { id: string; state: string }[] }>();
        const activeId = discovery.operations.find((operation) => {
            return operation.state === 'running';
        })?.id;

        expect(activeId).toBeDefined();
        const waiting: string[] = [];

        for (const tool of [
            'read',
            'write',
            'patch',
        ]) {
            const spy = vi.spyOn(CODE_TOOLS, tool as keyof typeof CODE_TOOLS);
            const queued = (await call(tool, {
                ...args(tool, 'waiting'),
                requestId: `queued-${tool}`,
                timeoutSeconds: 1,
            })).json<Reply>();

            expect(queued.operation).toMatchObject({
                state: 'queued',
                startedAt: null,
            });
            waiting.push(queued.operation.id);
            expect(spy).not.toHaveBeenCalled();
            const parallel = await completed(tool, {
                ...args(tool, 'parallel'),
                executionPolicy: 'parallel',
            });

            expect(parallel.operation.state).toBe('completed');
        }

        for (const id of waiting) {
            expect((await call('operation_status', { id })).json<Reply>().operation.state).toBe('queued');
            expect((await call('operation_cancel', { id })).json<Reply>().operation)
                .toMatchObject({
                    state: 'cancelled',
                    startedAt: null,
                });
        }

        expect((await call('operation_status', { id: activeId })).json<Reply>().operation.state).toBe('running');
        await call('operation_cancel', { id: activeId });
        await active;
        await vi.waitFor(async () => {
            return expect((await call('operation_status', { id: activeId })).json<Reply>().operation.state).toBe('cancelled');
        });
    });

    it.each([
        'read',
        'write',
        'patch',
    ])('returns a long %s handle and retains terminal cancellation', async (tool) => {
        await server.ready();
        vi.useFakeTimers({
            toFake: [
                'setTimeout',
                'clearTimeout',
                'Date',
                'performance',
            ],
        });
        vi.spyOn(CODE_TOOLS, tool as keyof typeof CODE_TOOLS).mockImplementation((_config, _input, execution) => {
            return new Promise<never>((_resolve, reject) => {
                const context = execution;

                context?.signal.addEventListener('abort', () => {
                    return reject(context.signal.reason);
                }, { once: true });
            });
        });
        const pending = call(tool, {
            ...args(tool, 'slow'),
            executionPolicy: 'parallel',
            requestId: tool,
        });

        await vi.waitFor(() => {
            return expect(CODE_TOOLS[tool as keyof typeof CODE_TOOLS]).toHaveBeenCalledOnce();
        });
        await vi.advanceTimersByTimeAsync(5000);
        const body = (await pending).json<Reply>();

        expect(body.operation.state).toBe('running');
        expect((await call('operation_result', { id: body.operation.id })).json<Reply>().operation.state).toBe('running');
        await call('operation_cancel', { id: body.operation.id });
        await vi.waitFor(async () => {
            const body2 = (await call('operation_result', { id: body.operation.id })).json<Reply>();

            expect(body2)
                .toMatchObject({
                    operation: { state: 'cancelled' },
                    result: { code: 'cancelled' },
                });
        });
    }, 10000);

    it.each([
        'queued',
        'parallel',
    ])('times out every file handler without polls under %s', async (executionPolicy) => {
        await server.ready();
        vi.useFakeTimers({
            toFake: [
                'setTimeout',
                'clearTimeout',
                'Date',
                'performance',
            ],
        });
        for (const tool of [
            'read',
            'write',
            'patch',
        ]) {
            vi.spyOn(CODE_TOOLS, tool as keyof typeof CODE_TOOLS).mockImplementation((_config, _input, execution) => {
                return new Promise<never>((_resolve, reject) => {
                    const context = execution;

                    context?.signal.addEventListener('abort', () => {
                        return reject(context.signal.reason);
                    }, { once: true });
                });
            });
            const pending = call(tool, {
                ...args(tool, 'deadline'),
                executionPolicy,
                timeoutSeconds: 1,
            });

            await vi.waitFor(() => {
                return expect(CODE_TOOLS[tool as keyof typeof CODE_TOOLS]).toHaveBeenCalledOnce();
            });
            await vi.advanceTimersByTimeAsync(1000);
            const body = (await pending).json<Reply>();

            expect(body)
                .toMatchObject({
                    code: 'timed_out',
                    operation: { state: 'timed_out' },
                });
        }
    }, 10000);

    it('retains stale-hash conflicts and failed patches without publishing a partial file', async () => {
        for (const tool of [
            'write',
            'patch',
        ]) {
            const payload = tool === 'write'
                ? {
                    path: repos.path('demo', 'README.md'),
                    content: 'new',
                    expectedHash: '0'.repeat(64),
                }
                : {
                    ...args('patch', 'conflict'),
                    operations: [
                        {
                            find: 'hello',
                            replace: 'new',
                        },
                        {
                            find: 'absent',
                            replace: '',
                        },
                    ],
                };
            const body = (await call(tool, payload)).json<Reply>();

            expect(body.operation.state).toBe('failed');
            expect(body.operation.changedPaths).toEqual([]);
            expect((await call('operation_result', { id: body.operation.id })).json<Reply>().result)
                .toMatchObject({ code: tool === 'write' ? 'conflict' : 'not_found' });
        }

        const pathResult = repos.path('demo', 'README.md');
        const contents = await readFile(pathResult, 'utf8');

        expect(contents).toBe('hello\nsecond\n');
    });
});
