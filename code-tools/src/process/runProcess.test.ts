import { EventEmitter } from 'node:events';

import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { runProcess, type RunProcessOptions } from './runProcess';

const { spawn } = vi.hoisted(() => {
    return { spawn: vi.fn() };
});

vi.mock('node:child_process', () => {
    return { spawn };
});

const PID = 4242;

class FakeStream extends EventEmitter {
    public setEncoding(): this {
        return this;
    }
}

function fakeChild() {
    const child = Object.assign(new EventEmitter(), {
        pid: PID,
        stdout: new FakeStream(),
        stderr: new FakeStream(),
    });

    spawn.mockReturnValue(child);

    return child;
}

let kill: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
    vi.useFakeTimers();
    kill = vi.spyOn(process, 'kill').mockReturnValue(true);
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    spawn.mockReset();
});

function run(options: Partial<RunProcessOptions> = {}) {
    return runProcess('bash', [
        '-c',
        'command',
    ], {
        cwd: '/work',
        maxOutputChars: 1000,
        ...options,
    });
}

describe('runProcess', () => {
    it('runs detached with stdin closed and returns the exit code, stdout and stderr', async () => {
        const child = fakeChild();
        const env = { PATH: '/bin' };
        const result = run({ env });

        child.stdout.emit('data', 'out\n');
        child.stderr.emit('data', 'err\n');
        child.emit('close', 3, null);

        await expect(result).resolves.toMatchObject({
            exitCode: 3,
            signal: null,
            stdout: 'out\n',
            stderr: 'err\n',
            timedOut: false,
            outputTruncated: false,
        });
        expect(spawn).toHaveBeenCalledWith('bash', [
            '-c',
            'command',
        ], {
            cwd: '/work',
            env,
            stdio: [
                'ignore',
                'pipe',
                'pipe',
            ],
            detached: true,
        });
        // A background process left by the command would keep the group alive.
        expect(kill).toHaveBeenCalledWith(-PID, 'SIGKILL');
    });

    it('keeps the end of a long output', async () => {
        const child = fakeChild();
        const result = run({ maxOutputChars: 20 });

        for (let line = 1; line <= 10000; line += 1) {
            child.stdout.emit('data', `${line}\n`);
        }

        child.emit('close', 0, null);
        const { stdout, outputTruncated } = await result;

        expect(stdout).toBe('997\n9998\n9999\n10000\n');
        expect(outputTruncated).toBe(true);
    });

    it('gives stderr at most half of the output budget', async () => {
        const child = fakeChild();
        const result = run({ maxOutputChars: 10 });

        child.stdout.emit('data', 'abcdefghij');
        child.stderr.emit('data', '0123456789');
        child.emit('close', 1, null);

        await expect(result).resolves.toMatchObject({
            stdout: 'fghij',
            stderr: '56789',
            outputTruncated: true,
        });
    });

    it('keeps the start of a long output when asked, and stops the process when it is full', async () => {
        const child = fakeChild();
        const result = run({
            maxOutputChars: 10,
            keep: 'start',
        });

        child.stdout.emit('data', 'y\ny\ny\n');
        expect(kill).not.toHaveBeenCalled();
        child.stdout.emit('data', 'y\ny\ny\n');
        expect(kill).toHaveBeenCalledWith(-PID, 'SIGKILL');
        child.emit('close', null, 'SIGKILL');

        await expect(result).resolves.toMatchObject({
            stdout: 'y\ny\ny\ny\ny\n',
            outputTruncated: true,
        });
    });

    it('kills the whole process group on timeout', async () => {
        const child = fakeChild();
        const result = run({ timeoutMs: 300 });

        await vi.advanceTimersByTimeAsync(299);
        expect(kill).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(kill).toHaveBeenCalledWith(-PID, 'SIGKILL');
        child.emit('close', null, 'SIGKILL');

        await expect(result).resolves.toMatchObject({
            timedOut: true,
            signal: 'SIGKILL',
        });
    });

    it('does not overflow long deadlines into an immediate timeout', async () => {
        const child = fakeChild();
        const result = run({ timeoutMs: 3_000_000_000 });

        await vi.advanceTimersByTimeAsync(60_000);
        expect(kill).not.toHaveBeenCalled();
        child.emit('close', 0, null);

        await expect(result).resolves.toMatchObject({ timedOut: false });
    });

    it('does not spawn when already aborted', async () => {
        const controller = new AbortController();
        const reason = new Error('cancelled');

        controller.abort(reason);

        const result = run({ signal: controller.signal });

        await expect(result).rejects.toBe(reason);
        expect(spawn).not.toHaveBeenCalled();
    });

    it('sends TERM to the group on cancellation, KILL after a second, and settles only on close', async () => {
        const child = fakeChild();
        const controller = new AbortController();
        const reason = new Error('cancelled');
        const streams: string[] = [];
        const result = run({
            signal: controller.signal,
            onOutput: (stream) => streams.push(stream),
        });
        let settled = false;

        result.catch(() => {}).finally(() => {
            settled = true;
        });
        child.stdout.emit('data', 'ready\n');
        child.stderr.emit('data', 'diagnostic\n');
        controller.abort(reason);
        expect(kill).toHaveBeenCalledWith(-PID, 'SIGTERM');
        expect(kill).not.toHaveBeenCalledWith(-PID, 'SIGKILL');

        await vi.advanceTimersByTimeAsync(1000);
        expect(kill).toHaveBeenCalledWith(-PID, 'SIGKILL');
        expect(settled).toBe(false);
        child.emit('close', null, 'SIGKILL');

        await expect(result).rejects.toBe(reason);
        expect(streams).toEqual([
            'stdout',
            'stderr',
        ]);
    });

    it('rejects with the spawn error', async () => {
        const child = fakeChild();
        const error = new Error('spawn bash ENOENT');
        const result = run();

        child.emit('error', error);

        await expect(result).rejects.toBe(error);
    });
});
