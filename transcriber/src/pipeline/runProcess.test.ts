import { EventEmitter } from 'node:events';

import {
    afterEach, describe, expect, it, vi,
} from 'vitest';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';

import { runProcess } from './runProcess';

const { spawn } = vi.hoisted(() => {
    return { spawn: vi.fn() };
});

vi.mock('node:child_process', () => {
    return { spawn };
});

/** The next spawn returns this child; the test emits its output and its close. */
function fakeChild() {
    const child = Object.assign(new EventEmitter(), {
        stdout: new EventEmitter(),
        stderr: new EventEmitter(),
        kill: vi.fn(),
    });

    spawn.mockReturnValue(child);

    return child;
}

afterEach(() => {
    spawn.mockReset();
});

function run({ signal, maxStdoutBytes }: { signal: AbortSignal | undefined; maxStdoutBytes: number }) {
    return runProcess({
        name: 'ffmpeg',
        file: 'ffmpeg',
        args: ['-i'],
        execution: createCommandExecution(signal === undefined ? {} : { signal }),
        maxStdoutBytes,
    });
}

describe('runProcess', () => {
    it('returns the stdout of a successful run', async () => {
        const child = fakeChild();
        const result = run({
            signal: undefined,
            maxStdoutBytes: 100,
        });

        const first = Buffer.from('ab', 'utf8');
        const second = Buffer.from('c', 'utf8');

        child.stdout.emit('data', first);
        child.stdout.emit('data', second);
        child.emit('close', 0);

        const stdout = await result;
        const text = stdout.toString('utf8');

        expect(text).toBe('abc');
    });

    it('reports the end of stderr when the program fails', async () => {
        const child = fakeChild();
        const result = run({
            signal: undefined,
            maxStdoutBytes: 100,
        });

        const stderr = Buffer.from('input.mp3: Invalid data found when processing input\n', 'utf8');

        child.stderr.emit('data', stderr);
        child.emit('close', 1);

        await expect(result).rejects.toMatchObject({
            code: 'command_failed',
            message: 'ffmpeg failed: input.mp3: Invalid data found when processing input',
        });
    });

    it('kills a program that prints too much', async () => {
        const child = fakeChild();
        const result = run({
            signal: undefined,
            maxStdoutBytes: 2,
        });

        const stdout = Buffer.from('abc', 'utf8');

        child.stdout.emit('data', stdout);
        expect(child.kill).toHaveBeenCalledWith('SIGKILL');
        child.emit('close', null);

        await expect(result).rejects.toThrow('ffmpeg printed more than 2 bytes');
    });

    it('kills the program when the operation is cancelled', async () => {
        const child = fakeChild();
        const controller = new AbortController();
        const result = run({
            signal: controller.signal,
            maxStdoutBytes: 100,
        });

        controller.abort(new Error('cancelled'));
        expect(child.kill).toHaveBeenCalledWith('SIGKILL');
        child.emit('close', null);

        await expect(result).rejects.toThrow('cancelled');
    });
});
