import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import type { NodeCommand } from './buildNodeCommand';
import { ExecutionManager, MAX_CONCURRENT_EXECUTIONS } from './executionManager';
import { type HostTarget, resolveHost } from './nodeHosts';
import { type CommandResult, runCommand } from './runCommand';

vi.mock('./runCommand', () => {
    return { runCommand: vi.fn() };
});
vi.mock('./nodeHosts', () => {
    return {
        resolveHost: vi.fn(),
    };
});

// The command answers at once: one macrotask lets every started command end.
const settle = () => {
    return new Promise<void>((resolve) => {
        setImmediate(resolve);
    });
};

const NOW = new Date('2026-11-22T10:00:00.000Z');

function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((onResolve, onReject) => {
        resolve = onResolve;
        reject = onReject;
    });

    return {
        promise,
        resolve,
        reject,
    };
}

const result: CommandResult = {
    exitCode: 0,
    signal: null,
    stdout: 'hetzner\n',
    stderr: '',
    outputTruncated: false,
    deadlineExceeded: false,
};

const request: NodeCommand = {
    executionId: 'e1',
    host: 'hetzner',
    command: 'hostname',
    timeoutSeconds: 30,
};

const run = vi.mocked(runCommand);
let manager: ExecutionManager;
const logger = {
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
};

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    run.mockReset();
    vi.mocked(resolveHost).mockReset().mockImplementation((host) => {
        const item = new Map<string, HostTarget>([
            [
                'hetzner',
                { kind: 'local' },
            ],
            [
                'senaev-madrid',
                {
                    kind: 'ssh',
                    destination: 'root@senaev-madrid',
                },
            ],
        ]).get(host);

        return Promise.resolve(item);
    });
    manager = new ExecutionManager({ logger });
});

afterEach(() => {
    vi.useRealTimers();
});

describe('ExecutionManager', () => {
    it('records the execution as running before the command, then the result', async () => {
        const pending = deferred<CommandResult>();

        run.mockImplementation(() => {
            expect(manager.get('e1')?.status).toBe('running');

            return pending.promise;
        });

        const started = await manager.start(request);

        expect(started).toMatchObject({
            kind: 'started',
            record: { status: 'running' },
        });
        expect(run).toHaveBeenCalledOnce();
        const slice = run.mock.lastCall?.[0].argv.slice(0, 8);

        expect(slice).toEqual([
            'nsenter',
            '--target',
            '1',
            '--all',
            '--root',
            '--wd',
            '--',
            'systemd-run',
        ]);

        pending.resolve({
            ...result,
            outputTruncated: true,
            stdoutTail: 'final output\n',
        });
        await settle();

        const item = manager.get('e1');

        expect(item).toMatchObject({
            status: 'completed',
            exitCode: 0,
            stdout: 'hetzner\n',
            outputTruncated: true,
            stdoutTail: 'final output\n',
            finishedAt: NOW.toISOString(),
        });
    });

    it('never runs the same execution ID twice, and refuses the ID with another request', async () => {
        run.mockResolvedValue(result);

        await manager.start(request);
        await settle();

        const startResult2 = manager.start(request);

        await expect(startResult2).resolves.toMatchObject({
            kind: 'existing',
            record: { status: 'completed' },
        });
        const startResult = manager.start({
            ...request,
            command: 'reboot',
        });

        await expect(startResult).resolves.toEqual({ kind: 'conflict' });
        expect(run).toHaveBeenCalledOnce();
    });

    it('runs one command when two starts of the same ID arrive at once', async () => {
        const pending = deferred<CommandResult>();

        run.mockReturnValue(pending.promise);

        const results = await Promise.all([
            manager.start(request),
            manager.start(request),
        ]);

        const sortedItems = results.map(({ kind }) => {
            return kind;
        }).sort();

        expect(sortedItems).toEqual([
            'existing',
            'started',
        ]);
        expect(run).toHaveBeenCalledOnce();

        pending.resolve(result);
        await settle();
    });

    it('refuses an unknown host without recording anything', async () => {
        const startResult = manager.start({
            ...request,
            host: 'galkin',
        });

        await expect(startResult).resolves.toEqual({ kind: 'unknown-host' });
        const item = manager.get('e1');

        expect(item).toBeUndefined();
        expect(run).not.toHaveBeenCalled();
    });

    it('refuses a new command while the maximum number of commands runs', async () => {
        const pending = deferred<CommandResult>();

        run.mockReturnValue(pending.promise);

        for (let index = 0; index < MAX_CONCURRENT_EXECUTIONS; index += 1) {
            await manager.start({
                ...request,
                executionId: `e${index}`,
            });
        }

        const startResult = manager.start({
            ...request,
            executionId: 'one-more',
        });

        await expect(startResult).resolves.toEqual({ kind: 'busy' });
        const item = manager.get('one-more');

        expect(item).toBeUndefined();

        pending.resolve(result);
        await settle();
    });

    it('keeps the limit when many starts arrive at once', async () => {
        const pending = deferred<CommandResult>();

        run.mockReturnValue(pending.promise);

        const starts = Array.from({ length: MAX_CONCURRENT_EXECUTIONS * 2 }, (_, index) => {
            return manager.start({
                ...request,
                executionId: `e${index}`,
            });
        });
        const results = await Promise.all(starts);

        const filteredItems2 = results.filter(({ kind }) => {
            return kind === 'started';
        });

        expect(filteredItems2).toHaveLength(MAX_CONCURRENT_EXECUTIONS);
        const filteredItems = results.filter(({ kind }) => {
            return kind === 'busy';
        });

        expect(filteredItems).toHaveLength(MAX_CONCURRENT_EXECUTIONS);
        expect(run).toHaveBeenCalledTimes(MAX_CONCURRENT_EXECUTIONS);

        pending.resolve(result);
        await settle();

        const startResult = manager.start({
            ...request,
            executionId: 'after',
        });

        await expect(startResult).resolves.toMatchObject({ kind: 'started' });
        await settle();
    });
    it('answers hosts-unavailable without recording anything when the node list cannot be read', async () => {
        vi.mocked(resolveHost).mockRejectedValue(new Error('kubectl failed'));

        const startResult = manager.start({
            ...request,
            host: 'senaev-madrid',
        });

        await expect(startResult).resolves.toEqual({ kind: 'hosts-unavailable' });
        const item = manager.get('e1');

        expect(item).toBeUndefined();
        expect(run).not.toHaveBeenCalled();
    });

    it('returns a saved execution again even when its host can no longer be resolved', async () => {
        run.mockResolvedValue(result);
        await manager.start({
            ...request,
            host: 'senaev-madrid',
        });
        await settle();

        vi.mocked(resolveHost).mockRejectedValue(new Error('kubectl failed'));

        const startResult = manager.start({
            ...request,
            host: 'senaev-madrid',
        });

        await expect(startResult).resolves.toMatchObject({
            kind: 'existing',
            record: { status: 'completed' },
        });
        expect(run).toHaveBeenCalledOnce();
    });

    it('records a remote command whose ssh ended with 255 as failed, and frees the slot at once', async () => {
        run.mockResolvedValueOnce({
            ...result,
            exitCode: 255,
        }).mockResolvedValue(result);

        const started = await manager.start({
            ...request,
            host: 'senaev-madrid',
        });

        await settle();

        const item = manager.get('e1');

        expect(item).toMatchObject({
            status: 'failed',
            exitCode: 255,
            error: `ssh exited with 255: the connection failed, or the command exited with 255; it may still run on the host until ${started.kind === 'started' ? started.record.endsBy : ''}`,
        });
        const startResult = manager.start({
            ...request,
            executionId: 'e2',
        });

        await expect(startResult).resolves.toMatchObject({ kind: 'started' });
    });

    it('records a command whose wait a signal ended as failed', async () => {
        run.mockResolvedValueOnce({
            ...result,
            exitCode: null,
            signal: 'SIGTERM',
        });

        await manager.start(request);
        await settle();

        const item = manager.get('e1');

        expect(item).toMatchObject({
            status: 'failed',
            signal: 'SIGTERM',
            error: expect.stringMatching(/^A signal ended the wait for the command; it may still run on the host until /) as unknown,
        });
    });

    it('gives the command its whole timeout', async () => {
        run.mockResolvedValue(result);

        await manager.start(request);
        await settle();

        expect(run.mock.lastCall?.[0].argv).toContain('--property=RuntimeMaxSec=30');
        expect(run.mock.lastCall?.[0].deadlineMs).toBe(30_000 + 70_000);
        expect(manager.get('e1')?.status).toBe('completed');
    });

    it('records a command that cannot start as failed', async () => {
        run.mockRejectedValue(new Error('spawn nsenter ENOENT'));

        await manager.start(request);
        await settle();

        const item = manager.get('e1');

        expect(item).toMatchObject({
            status: 'failed',
            error: 'spawn nsenter ENOENT',
        });
    });

    it('records a command killed at its deadline as failed, with its output', async () => {
        run.mockResolvedValue({
            ...result,
            exitCode: null,
            signal: 'SIGKILL',
            deadlineExceeded: true,
        });

        await manager.start(request);
        await settle();

        const item = manager.get('e1');

        expect(item).toMatchObject({
            status: 'failed',
            signal: 'SIGKILL',
            stdout: 'hetzner\n',
        });
    });

    it('logs neither the command nor its output', async () => {
        run.mockResolvedValue({
            ...result,
            stdout: 'secret-output',
        });

        await manager.start({
            ...request,
            command: 'echo secret-command',
        });
        await settle();

        const serialized = JSON.stringify(logger.info.mock.calls);

        expect(serialized).not.toMatch(/secret/);
    });
});

describe('stop', () => {
    const isStop = (argv: readonly string[]) => {
        return argv.some((arg) => {
            return arg.includes('systemctl');
        });
    };

    it('stops a running command, then records it as stopped', async () => {
        const pending = deferred<CommandResult>();

        run.mockImplementation(({ argv }) => {
            return (isStop(argv)
                ? Promise.resolve({
                    ...result,
                    stdout: '',
                })
                : pending.promise);
        });
        await manager.start(request);

        const stopResult = manager.stop('e1');

        await expect(stopResult).resolves.toMatchObject({
            kind: 'stopped',
            record: { status: 'running' },
        });
        const slice = run.mock.lastCall?.[0].argv.slice(7);

        expect(slice).toEqual([
            '/bin/sh',
            '-c',
            'touch \'/run/node-shell-e1.stop\' && systemctl stop node-shell-e1',
        ]);

        pending.resolve({
            ...result,
            exitCode: 143,
        });
        await settle();

        const item = manager.get('e1');

        expect(item).toMatchObject({
            status: 'stopped',
            exitCode: 143,
            stoppedAt: NOW.toISOString(),
        });
    });

    it('records a confirmed stop as stopped, also when ssh then ends with 255', async () => {
        const pending = deferred<CommandResult>();

        run.mockImplementation(({ argv }) => {
            return (isStop(argv)
                ? Promise.resolve(result)
                : pending.promise);
        });
        await manager.start({
            ...request,
            host: 'senaev-madrid',
        });

        const stopResult = manager.stop('e1');

        await expect(stopResult).resolves.toMatchObject({ kind: 'stopped' });
        pending.resolve({
            ...result,
            exitCode: 255,
        });
        await settle();

        const item2 = manager.get('e1');

        expect(item2).toMatchObject({ status: 'stopped' });
        const item = manager.get('e1');

        expect(item).not.toHaveProperty('error');
    });

    it('keeps a confirmed stop when the same stop is asked for again', async () => {
        const pending = deferred<CommandResult>();

        run.mockImplementation(({ argv }) => {
            return (isStop(argv)
                ? Promise.resolve(result)
                : pending.promise);
        });
        await manager.start({
            ...request,
            host: 'senaev-madrid',
        });

        const stopResult2 = manager.stop('e1');

        await expect(stopResult2).resolves.toMatchObject({ kind: 'stopped' });
        run.mockImplementation(() => {
            return Promise.resolve({
                ...result,
                exitCode: 255,
            });
        });
        const stopResult = manager.stop('e1');

        await expect(stopResult).resolves.toMatchObject({ kind: 'stopped' });
        pending.resolve({
            ...result,
            exitCode: 255,
        });
        await settle();

        const item = manager.get('e1');

        expect(item).toMatchObject({ status: 'stopped' });
        const startResult = manager.start({
            ...request,
            executionId: 'e2',
        });

        await expect(startResult).resolves.toMatchObject({ kind: 'started' });
    });
    it('tries a stop again when the last one failed', async () => {
        const pending = deferred<CommandResult>();

        run.mockImplementation(({ argv }) => {
            return (isStop(argv)
                ? Promise.resolve({
                    ...result,
                    exitCode: 255,
                })
                : pending.promise);
        });
        await manager.start({
            ...request,
            host: 'senaev-madrid',
        });

        const stopResult = manager.stop('e1');

        await expect(stopResult).resolves.toEqual({ kind: 'stop-failed' });
        run.mockImplementation(({ argv }) => {
            return (isStop(argv) ? Promise.resolve(result) : pending.promise);
        });
        const stopResult2 = manager.stop('e1');

        await expect(stopResult2).resolves.toMatchObject({ kind: 'stopped' });
        const filteredItems = run.mock.calls.filter(([{ argv }]) => {
            return isStop(argv);
        });

        expect(filteredItems).toHaveLength(2);

        pending.resolve({
            ...result,
            exitCode: 143,
        });
        await settle();

        const item = manager.get('e1');

        expect(item).toMatchObject({ status: 'stopped' });
    });

    it('treats a unit that is already gone as stopped', async () => {
        const pending = deferred<CommandResult>();

        run.mockImplementation(({ argv }) => {
            return (isStop(argv)
                ? Promise.resolve({
                    ...result,
                    exitCode: 5,
                })
                : pending.promise);
        });
        await manager.start(request);

        const stopResult = manager.stop('e1');

        await expect(stopResult).resolves.toMatchObject({ kind: 'stopped' });
        pending.resolve(result);
        await settle();
    });

    it('answers stop-failed when systemctl fails, and keeps the command running', async () => {
        const pending = deferred<CommandResult>();

        run.mockImplementation(({ argv }) => {
            return (isStop(argv)
                ? Promise.resolve({
                    ...result,
                    exitCode: 255,
                })
                : pending.promise);
        });
        await manager.start({
            ...request,
            host: 'senaev-madrid',
        });

        const stopResult = manager.stop('e1');

        await expect(stopResult).resolves.toEqual({ kind: 'stop-failed' });
        expect(manager.get('e1')?.status).toBe('running');
        pending.resolve(result);
        await settle();

        expect(manager.get('e1')?.status).toBe('completed');
        const item = manager.get('e1');

        expect(item).not.toHaveProperty('stoppedAt');
    });

    it('runs nothing for a finished execution, and answers not-found for an unknown one', async () => {
        run.mockResolvedValue(result);
        await manager.start(request);
        await settle();
        run.mockClear();

        const stopResult2 = manager.stop('e1');

        await expect(stopResult2).resolves.toMatchObject({
            kind: 'not-running',
            record: { status: 'completed' },
        });
        const stopResult = manager.stop('unknown');

        await expect(stopResult).resolves.toEqual({ kind: 'not-found' });
        expect(run).not.toHaveBeenCalled();
    });
});

describe('removeFinishedOlderThan', () => {
    it('forgets only the commands that finished before the retention', async () => {
        const pending = deferred<CommandResult>();

        run.mockResolvedValueOnce(result).mockReturnValue(pending.promise);
        await manager.start(request);
        await settle();
        vi.setSystemTime(NOW.getTime() + 60_000);
        await manager.start({
            ...request,
            executionId: 'e2',
        });

        const removeFinishedOlderThanResult2 = manager.removeFinishedOlderThan(60_000);

        expect(removeFinishedOlderThanResult2).toBe(0);
        const removeFinishedOlderThanResult = manager.removeFinishedOlderThan(59_999);

        expect(removeFinishedOlderThanResult).toBe(1);
        const item = manager.get('e1');

        expect(item).toBeUndefined();
        expect(manager.get('e2')?.status).toBe('running');

        pending.resolve(result);
        await settle();
    });
});
