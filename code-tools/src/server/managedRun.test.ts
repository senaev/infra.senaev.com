import { RUN_LIMITS } from 'senaev-utils/src/codeTools/codeToolLimits';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';
import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import {
    fakeRunProcess,
} from '../process/test-utils/fakeRunProcess.test-util';
import { createTestRepositories, type TestRepositories } from '../tools/createTestRepositories.test-util';

import { createTestCodeToolsServer, type TestCodeToolsServer } from './createTestCodeToolsServer.test-util';

vi.mock('../process/runProcess', async () => {
    const { fakeRunProcess: fake } = await import('../process/test-utils/fakeRunProcess.test-util.js');

    return { runProcess: fake.runProcess };
});

type Reply = {
    status: string; code?: string; exitCode?: number; stdout?: string; outputTruncated?: boolean;
    operation: { id: string; state: string; timeoutSeconds: number; startedAt: number | null; updatedAt: number };
    result?: { exitCode?: number; stdout?: string; outputTruncated?: boolean; code?: string };
    logs?: { cursor: number; stream: string; text: string }[];
    nextCursor?: number;
};

describe('managed shell execution', () => {
    let repos: TestRepositories;
    let server: TestCodeToolsServer;

    beforeEach(async () => {
        repos = await createTestRepositories({ demo: { 'README.md': 'repair access' } });
        server = createTestCodeToolsServer(repos.config);
    });
    afterEach(async () => {
        await server.close();
        await repos.remove();
        fakeRunProcess.reset();
        vi.useRealTimers();
    });
    function call(tool: string, payload: JsonObject = {}) {
        return server.inject({
            method: 'POST',
            url: `/code/${tool}`,
            payload,
        });
    }

    function run(command: string, args: JsonObject = {}) {
        return call('run', {
            cwd: repos.path('demo'),
            command,
            ...args,
        });
    }

    async function state(id: string) {
        return (await call('operation_status', { id })).json<Reply>().operation.state;
    }

    it('retains a nonzero exit as a failed command result and deduplicates mutations', async () => {
        const args = {
            requestId: 'once',
            timeoutSeconds: 10800,
        };

        fakeRunProcess.nextExits({
            exitCode: 7,
            stdout: 'out\n',
            stderr: 'err\n',
        });
        const first = (await run('echo once >> counter; echo out; echo err >&2; exit 7', args)).json<Reply>();
        const duplicate = (await run('echo once >> counter; echo out; echo err >&2; exit 7', args)).json<Reply>();

        expect(first).toMatchObject({
            status: 'ok',
            exitCode: 7,
            stdout: 'out\n',
            operation: {
                state: 'failed',
                timeoutSeconds: 10800,
            },
        });
        expect(duplicate.operation.id).toBe(first.operation.id);
        expect(fakeRunProcess.runProcess).toHaveBeenCalledTimes(1);
        expect((await call('operation_result', { id: first.operation.id })).json<Reply>().result?.exitCode).toBe(7);
        expect((await run('true', args)).statusCode).toBe(409);
    });

    it('retains signal termination as a failed command outcome', async () => {
        fakeRunProcess.nextExits({
            exitCode: null,
            signal: 'SIGTERM',
        });
        const body = (await run('kill -TERM $$')).json<Reply>();

        expect(body).toMatchObject({
            exitCode: null,
            signal: 'SIGTERM',
            operation: { state: 'failed' },
        });
        const body2 = (await call('operation_result', { id: body.operation.id })).json();

        expect(body2)
            .toMatchObject({
                result: {
                    exitCode: null,
                    signal: 'SIGTERM',
                },
                operation: { state: 'failed' },
            });
    });

    it('streams logs, cancels queued work and holds the shared slot until the process closes', async () => {
        fakeRunProcess.nextRunsUntilAborted({
            stdout: 'ready\n',
            stderr: 'diagnostic\n',
        }, true);
        const running = run('long-running');

        await vi.waitFor(() => expect(fakeRunProcess.started).toHaveLength(1));
        const { operations } = (await call('operations')).json<{ operations: { id: string }[] }>();
        const id = operations[0]?.id ?? '';
        const active = (await call('operation_status', { id })).json<Reply>();

        expect(active.operation).toMatchObject({
            state: 'running',
            timeoutSeconds: 60,
        });
        expect(active.logs).toEqual([
            expect.objectContaining({
                stream: 'stdout',
                text: 'ready\n',
            }),
            expect.objectContaining({
                stream: 'stderr',
                text: 'diagnostic\n',
            }),
        ]);
        expect((await call('operation_status', {
            id,
            cursor: active.nextCursor,
        })).json<Reply>().logs).toEqual([]);

        const parallelArgs = {
            executionPolicy: 'parallel',
            requestId: 'parallel-once',
        };

        fakeRunProcess.nextExits({ stdout: 'independent\n' });
        const parallel = (await run('echo independent', parallelArgs)).json<Reply>();

        expect(parallel).toMatchObject({
            stdout: 'independent\n',
            operation: {
                executionPolicy: 'parallel',
                state: 'completed',
            },
        });
        const repeated = (await run('echo independent', parallelArgs)).json<Reply>();

        expect(repeated).toEqual(parallel);
        expect((await run('echo independent', {
            ...parallelArgs,
            executionPolicy: 'queued',
        })).statusCode).toBe(409);
        const parallelResult = (await call('operation_result', { id: parallel.operation.id })).json<Reply>();

        expect(parallelResult).toMatchObject({ result: { stdout: 'independent\n' } });
        const activeState = await state(id);

        expect(activeState).toBe('running');

        const queued = (await run('echo should-not-run > forbidden', { timeoutSeconds: 1 })).json<Reply>();

        expect(queued.operation.state).toBe('queued');
        expect((await call('operation_cancel', { id: queued.operation.id })).json<Reply>().operation).toMatchObject({
            state: 'cancelled',
            startedAt: null,
        });
        expect((await call('read', { paths: [repos.path('demo', 'README.md')] })).statusCode).toBe(200);

        await call('operation_cancel', { id });
        const next = (await call('list', { folder: repos.root })).json<Reply>();

        // The cancelled shell still holds the slot until its process group is gone.
        expect(next.operation.state).toBe('queued');
        const waiting = await state(next.operation.id);

        expect(waiting).toBe('queued');
        fakeRunProcess.started[0]?.close();
        await vi.waitFor(async () => {
            const cancelled = await state(id);

            expect(cancelled).toBe('cancelled');
        });
        expect((await running).json<Reply>().operation.id).toBe(id);
        await vi.waitFor(async () => {
            expect((await call('operation_result', { id: next.operation.id })).json<Reply>().operation.state).toBe('completed');
        });
        const commands = fakeRunProcess.started.map((process) => process.args[1]);

        expect(commands).toEqual([
            'long-running',
            'echo independent',
        ]);
    });

    it('stops a running shell at the runtime deadline without polling, then runs the next one', async () => {
        await server.ready();
        vi.useFakeTimers({
            toFake: [
                'setTimeout',
                'clearTimeout',
                'Date',
                'performance',
            ],
        });
        fakeRunProcess.nextRunsUntilAborted({ stdout: 'started\n' });
        const pending = run('sleep 30', { timeoutSeconds: 1 });

        await vi.waitFor(() => expect(fakeRunProcess.started).toHaveLength(1));
        await vi.advanceTimersByTimeAsync(1000);
        const body = (await pending).json<Reply>();

        expect(body).toMatchObject({
            status: 'error',
            code: 'timed_out',
            operation: { state: 'timed_out' },
        });
        const retained = (await call('operation_result', { id: body.operation.id })).json<Reply>();

        expect(retained).toMatchObject({
            result: { code: 'timed_out' },
            logs: expect.arrayContaining([expect.objectContaining({ text: 'started\n' })]),
        });
        fakeRunProcess.nextExits({ stdout: 'recovered' });
        expect((await run('printf recovered')).json<Reply>().stdout).toBe('recovered');
    });

    it('bounds the output of a command and rejects invalid execution parameters', async () => {
        fakeRunProcess.nextExits({
            stdout: 'end of the output\n',
            outputTruncated: true,
        });
        const body = (await run('seq 1 20000')).json<Reply>();

        expect(body.outputTruncated).toBe(true);
        expect(fakeRunProcess.started[0]?.options.maxOutputChars).toBe(RUN_LIMITS.maxOutputChars);
        expect(RUN_LIMITS.maxOutputChars).toBeLessThanOrEqual(30000);
        for (const timeoutSeconds of [
            0,
            -1,
            1.5,
            null,
            '60',
        ]) {
            expect((await run('true', { timeoutSeconds })).statusCode).toBe(400);
        }

        expect((await run('true', { mode: 'async' })).statusCode).toBe(400);
        expect((await run('true', { waitSeconds: 5 })).statusCode).toBe(400);
        expect(fakeRunProcess.runProcess).toHaveBeenCalledTimes(1);
    });
});
