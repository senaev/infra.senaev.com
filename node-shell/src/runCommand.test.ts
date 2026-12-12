import { EventEmitter } from 'node:events';

import { NODE_SHELL_STDOUT_PREVIEW_CHARACTERS } from 'senaev-utils/src/nodeShell/nodeShellContract';
import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { runCommand } from './runCommand';

const { spawn } = vi.hoisted(() => {
    return { spawn: vi.fn() };
});

vi.mock('node:child_process', () => {
    return { spawn };
});

const PID = 4242;

class FakeStream extends EventEmitter {
    public destroy = vi.fn();
}

/** The next spawn returns this child; the test emits its output and its close. */
function fakeChild() {
    const child = Object.assign(new EventEmitter(), {
        pid: PID,
        stdout: new FakeStream(),
        stderr: new FakeStream(),
        kill: vi.fn(),
    });

    spawn.mockReturnValue(child);

    return child;
}

/** Emits the text as bytes, as a child process does. */
function print(stream: FakeStream, text: string | Buffer) {
    const bytes = Buffer.from(text);

    stream.emit('data', bytes);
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

function run(maxOutputBytes = 1024, deadlineMs = 5000) {
    return runCommand({
        argv: [
            '/bin/sh',
            '-c',
            'command',
        ],
        deadlineMs,
        maxOutputBytes,
    });
}

describe('runCommand', () => {
    it('runs the program detached with stdin closed, and returns stdout, stderr and the exit code', async () => {
        const child = fakeChild();
        const result = run();

        print(child.stdout, 'out');
        print(child.stderr, 'err');
        child.emit('close', 3, null);

        await expect(result).resolves.toEqual({
            exitCode: 3,
            signal: null,
            stdout: 'out',
            stderr: 'err',
            outputTruncated: false,
            deadlineExceeded: false,
        });
        expect(spawn).toHaveBeenCalledWith('/bin/sh', [
            '-c',
            'command',
        ], {
            detached: true,
            stdio: [
                'ignore',
                'pipe',
                'pipe',
            ],
        });
    });

    it('keeps at most maxOutputBytes of each stream', async () => {
        const child = fakeChild();
        const result = run(4);

        print(child.stdout, '0123');
        print(child.stdout, '456789');
        print(child.stderr, 'abcdefghij');
        child.emit('close', 0, null);

        await expect(result).resolves.toMatchObject({
            stdout: '0123',
            stderr: 'abcd',
            outputTruncated: true,
            stdoutTail: '0123456789',
        });
    });

    it('keeps the last preview-sized run of stdout code points after reaching the output limit', async () => {
        const child = fakeChild();
        const tail = '🙂'.repeat(NODE_SHELL_STDOUT_PREVIEW_CHARACTERS);
        const result = run(1024);
        const filler = 'x'.repeat(2000);

        print(child.stdout, filler);
        // The tail arrives in pieces that split its characters.
        const bytes = Buffer.from(`🙂${tail}`);

        for (let offset = 0; offset < bytes.length; offset += 7) {
            const piece = bytes.subarray(offset, offset + 7);

            print(child.stdout, piece);
        }

        child.emit('close', 0, null);
        const completed = await result;

        expect(completed.stdout).toHaveLength(1024);
        expect(completed.outputTruncated).toBe(true);
        expect(completed.stdoutTail).toBe(tail);
    });

    it('omits a stdout tail when only stderr was truncated', async () => {
        const child = fakeChild();
        const result = run(4);

        print(child.stdout, 'out');
        print(child.stderr, 'abcdefghij');
        child.emit('close', 0, null);
        const completed = await result;

        expect(completed.stdout).toBe('out');
        expect(completed.outputTruncated).toBe(true);
        expect(completed).not.toHaveProperty('stdoutTail');
    });

    it('keeps the output within maxOutputBytes after UTF-8 decoding', async () => {
        const child = fakeChild();
        const result = run(6);
        const invalid = Buffer.alloc(6, 0xff);

        print(child.stdout, invalid);
        child.emit('close', 0, null);
        const completed = await result;
        const decodedOutput = '�'.repeat(6);

        expect(completed.stdout).toBe('��');
        expect(completed.outputTruncated).toBe(true);
        expect(completed.stdoutTail).toBe(decodedOutput);
    });

    it('kills the process group at the deadline and stops reading its output', async () => {
        const child = fakeChild();
        const result = run(1024, 50);

        await vi.advanceTimersByTimeAsync(49);
        expect(kill).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);

        expect(kill).toHaveBeenCalledWith(-PID, 'SIGKILL');
        expect(child.stdout.destroy).toHaveBeenCalled();
        expect(child.stderr.destroy).toHaveBeenCalled();
        child.emit('close', null, 'SIGKILL');

        await expect(result).resolves.toMatchObject({
            exitCode: null,
            signal: 'SIGKILL',
            deadlineExceeded: true,
        });
    });

    it('kills only the process when its group cannot be killed', async () => {
        const child = fakeChild();
        const result = run(1024, 50);

        kill.mockImplementation(() => {
            throw new Error('ESRCH');
        });
        await vi.advanceTimersByTimeAsync(50);

        expect(child.kill).toHaveBeenCalledWith('SIGKILL');
        child.emit('close', null, 'SIGKILL');
        await expect(result).resolves.toMatchObject({ deadlineExceeded: true });
    });

    it('rejects when the program cannot start, and an empty argv', async () => {
        const child = fakeChild();
        const result = run();
        const error = Object.assign(new Error('spawn /bin/sh ENOENT'), { code: 'ENOENT' });

        child.emit('error', error);

        await expect(result).rejects.toBe(error);
        const empty = runCommand({
            argv: [],
            deadlineMs: 5000,
            maxOutputBytes: 1024,
        });

        await expect(empty).rejects.toThrow('Empty argv');
    });
});
