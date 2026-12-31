import { createCommandExecution, type CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { withCommandExecution } from 'senaev-utils/src/commands/test-utils/withCommandExecution.test-util';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';
import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import {
    fakeRunProcess,
} from '../process/test-utils/fakeRunProcess.test-util';
import { ripgrepJson } from '../process/test-utils/processResult.test-util';
import { CODE_TOOLS } from '../tools/codeTools';
import { createTestRepositories, type TestRepositories } from '../tools/createTestRepositories.test-util';
import { listTool } from '../tools/listTool';
import { searchTool } from '../tools/searchTool';
import { parseRipgrepJson } from '../tools/searchCommand';

import { createTestCodeToolsServer, type TestCodeToolsServer } from './createTestCodeToolsServer.test-util';

const metadata = vi.hoisted(() => {
    return { beforeStat: (_path: unknown) => undefined as void };
});

vi.mock('../process/runProcess', async () => {
    const { fakeRunProcess: fake } = await import('../process/test-utils/fakeRunProcess.test-util.js');

    return { runProcess: fake.runProcess };
});

vi.mock('node:fs/promises', async () => {
    const { memoryFsPromises: original } = await import('senaev-utils/src/files/test-utils/memoryFs.test-util.js');

    return {
        ...original,
        stat: (...args: Parameters<typeof original.stat>) => {
            metadata.beforeStat(args[0]);

            return original.stat(...args);
        },
    };
});

type Reply = {
    status: string; code?: string; files?: unknown[]; entries?: unknown[];
    operation: { id: string; state: string; startedAt: number | null; timeoutSeconds: number };
    result?: { code?: string; files?: unknown[]; entries?: unknown[] };
    logs?: { text: string }[];
};

describe('managed search and list', () => {
    let repos: TestRepositories;
    let server: TestCodeToolsServer;

    beforeEach(async () => {
        repos = await createTestRepositories({
            demo: {
                'README.md': 'needle\n',
                'src/a.ts': 'needle\n',
            },
        });
        server = createTestCodeToolsServer(repos.config);
    });
    afterEach(async () => {
        await server.close();
        await repos.remove();
        vi.restoreAllMocks();
        vi.useRealTimers();
        fakeRunProcess.reset();
        metadata.beforeStat = () => undefined;
    });
    function call(tool: string, payload: JsonObject = {}) {
        return server.inject({
            method: 'POST',
            url: `/code/${tool}`,
            payload,
        });
    }

    async function state(id: string) {
        return (await call('operation_status', { id })).json<Reply>().operation.state;
    }

    it('preserves results, no matches and search errors with shared execution arguments', async () => {
        const matches = ripgrepJson([
            {
                path: 'README.md',
                line: 1,
                text: 'needle',
            },
            {
                path: 'src/a.ts',
                line: 1,
                text: 'needle',
            },
        ]);

        fakeRunProcess.nextExits(
            { stdout: 'README.md\0src/a.ts\0' },
            { stdout: matches },
            { exitCode: 1 },
            {
                exitCode: 2,
                stderr: 'regex parse error: unclosed group\n',
            }
        );
        for (const tool of [
            'list',
            'search',
        ]) {
            const args = {
                folder: repos.path('demo'),
                requestId: tool,
                timeoutSeconds: 10800,
                ...tool === 'search' ? { queries: ['needle'] } : { recursive: true },
            };
            const first = (await call(tool, args)).json<Reply>();
            const repeat = (await call(tool, args)).json<Reply>();

            expect(first.operation).toMatchObject({
                state: 'completed',
                timeoutSeconds: 10800,
            });
            expect(repeat.operation.id).toBe(first.operation.id);
            expect((await call('operation_result', { id: first.operation.id })).json<Reply>().result)
                .toMatchObject(tool === 'search' ? { files: first.files } : { entries: first.entries });
        }

        const body2 = (await call('search', {
            folder: repos.path('demo'),
            queries: ['missing'],
        })).json<Reply>();

        expect(body2)
            .toMatchObject({
                status: 'ok',
                matchedFiles: 0,
                operation: { state: 'completed' },
            });
        const body3 = (await call('search', {
            folder: repos.path('demo'),
            queries: ['('],
            regex: true,
        })).json<Reply>();

        expect(body3)
            .toMatchObject({
                status: 'error',
                code: 'invalid_arguments',
                operation: { state: 'failed' },
            });
        const body = (await call('list', { folder: repos.path('missing') })).json<Reply>();

        expect(body).toMatchObject({
            status: 'error',
            code: 'not_found',
            operation: { state: 'failed' },
        });
        for (const tool of [
            'list',
            'search',
        ]) {
            expect((await call(tool, {
                folder: repos.path('demo'),
                ...tool === 'search' ? { queries: ['needle'] } : {},
                timeoutSeconds: 0,
            })).statusCode).toBe(400);
        }
    });

    it('shares the queue, cancels waiting search without invoking it and excludes queue time', async () => {
        await server.ready();
        vi.useFakeTimers({
            toFake: [
                'setTimeout',
                'clearTimeout',
                'Date',
                'performance',
            ],
        });
        let release: () => void = () => undefined;
        let started: () => void = () => undefined;
        const entered = new Promise<void>((resolve) => {
            started = resolve;
        });
        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });

        vi.spyOn(CODE_TOOLS, 'run').mockImplementation(async () => {
            started();
            await gate;

            return { exitCode: 0 };
        });
        const search = vi.spyOn(CODE_TOOLS, 'search');
        const active = call('run', {
            cwd: repos.root,
            command: 'true',
        });

        await entered;
        const queuedSearch = (await call('search', {
            folder: repos.path('demo'),
            queries: ['needle'],
        })).json<Reply>();
        const queuedList = (await call('list', {
            folder: repos.path('demo'),
            timeoutSeconds: 1,
        })).json<Reply>();

        expect(queuedList.operation.state).toBe('queued');
        expect((await call('operation_cancel', { id: queuedSearch.operation.id })).json<Reply>().operation)
            .toMatchObject({
                state: 'cancelled',
                startedAt: null,
            });
        expect((await call('read', {
            executionPolicy: 'parallel',
            paths: [repos.path('demo', 'README.md')],
        })).statusCode).toBe(200);
        await vi.advanceTimersByTimeAsync(1100);
        release();
        await active;
        await vi.waitFor(async () => {
            expect((await call('operation_result', { id: queuedList.operation.id })).json<Reply>().operation.state)
                .toBe('completed');
        }, { timeout: 3000 });
        expect(search).not.toHaveBeenCalled();
    });

    function useFakeTimers() {
        vi.useFakeTimers({
            toFake: [
                'setTimeout',
                'clearTimeout',
                'Date',
                'performance',
            ],
        });
    }

    it('aborts ripgrep on the common deadline and never returns a partial success', async () => {
        await server.ready();
        useFakeTimers();
        fakeRunProcess.nextRunsUntilAborted({ stdout: 'partial-json-output\n' });
        const pending = call('search', {
            folder: repos.path('demo'),
            queries: ['needle'],
            timeoutSeconds: 1,
        });

        await vi.waitFor(() => expect(fakeRunProcess.started).toHaveLength(1));
        await vi.advanceTimersByTimeAsync(1000);
        const body = (await pending).json<Reply>();

        expect(body).toMatchObject({
            status: 'error',
            code: 'timed_out',
            operation: { state: 'timed_out' },
        });
        const retained = (await call('operation_result', { id: body.operation.id })).json<Reply>();

        expect(retained.result).toMatchObject({ code: 'timed_out' });
        expect(retained.result).not.toHaveProperty('files');
        const expectedObject = expect.objectContaining({ text: 'partial-json-output\n' });

        expect(retained.logs).toContainEqual(expectedObject);
    });

    it('waits for ripgrep cleanup before list releases its slot', async () => {
        await server.ready();
        useFakeTimers();
        fakeRunProcess.nextRunsUntilAborted({ stdout: 'list-started\n' }, true);
        const pending = call('list', {
            folder: repos.path('demo'),
            recursive: true,
            timeoutSeconds: 1,
        });

        await vi.waitFor(() => expect(fakeRunProcess.started).toHaveLength(1));
        await vi.advanceTimersByTimeAsync(1000);
        const next = (await call('list', { folder: repos.path('demo') })).json<Reply>();

        expect(next.operation.state).toBe('queued');
        expect((await call('read', {
            executionPolicy: 'parallel',
            paths: [repos.path('demo', 'README.md')],
        })).statusCode).toBe(200);
        const waiting = await state(next.operation.id);

        expect(waiting).toBe('queued');
        fakeRunProcess.started[0]?.close();
        const body = (await pending).json<Reply>();

        expect(body.operation.state).toBe('timed_out');
        await vi.waitFor(async () => {
            const finished = await state(next.operation.id);

            expect(finished).toBe('completed');
        });
    });

    it('stops scheduling metadata reads and does not swallow their abort', async () => {
        const controller = new AbortController();
        const reason = new Error('metadata stopped');
        const readPaths: string[] = [];

        fakeRunProcess.nextExits({ stdout: 'README.md\0src/a.ts\0' });
        metadata.beforeStat = (path) => {
            const value = String(path);

            if (value === repos.path('demo', 'README.md')) {
                readPaths.push(value);
                controller.abort(reason);
                throw reason;
            }

            if (value === repos.path('demo', 'src/a.ts')) {
                readPaths.push(value);
            }
        };

        const withCommandExecutionResult = withCommandExecution({
            signal: controller.signal,
            log: () => undefined,
            changedPaths: new Set<string>(),
        }, (execution: CommandExecution) => listTool(repos.config, {
            folder: repos.path('demo'),
            recursive: true,
        }, execution));

        await expect(withCommandExecutionResult).rejects.toBe(reason);
        expect(readPaths).toEqual([repos.path('demo', 'README.md')]);
    });

    it('checks already-aborted contexts and yields while parsing large result batches', async () => {
        const aborted = new AbortController();
        const reason = new Error('stop');

        aborted.abort(reason);
        const context = {
            signal: aborted.signal,
            log: () => undefined,
            changedPaths: new Set<string>(),
        };

        for (const tool of [
            listTool,
            searchTool,
        ]) {
            const withCommandExecutionResult = withCommandExecution<unknown>(context, (execution: CommandExecution) => tool(repos.config, {
                folder: repos.path('demo'),
                queries: ['needle'],
            }, execution));

            await expect(withCommandExecutionResult).rejects.toBe(reason);
        }

        const controller = new AbortController();
        const line = JSON.stringify({
            type: 'match',
            data: {
                path: { text: 'README.md' },
                lines: { text: 'needle\n' },
                line_number: 1,
                submatches: [],
            },
        });

        setImmediate(() => setImmediate(() => controller.abort(reason)));
        const withCommandExecutionResult = withCommandExecution(
            {
                ...context,
                signal: controller.signal,
            },
            () => {
                const joined = Array.from({ length: 2000 }, () => line).join('\n');
                const commandExecution = createCommandExecution({ signal: controller.signal });

                return parseRipgrepJson(joined, commandExecution);
            }
        );

        await expect(withCommandExecutionResult).rejects.toBe(reason);
    });
});
