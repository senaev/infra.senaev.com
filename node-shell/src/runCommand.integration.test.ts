import { NODE_SHELL_STDOUT_PREVIEW_CHARACTERS } from 'senaev-utils/src/nodeShell/nodeShellContract';
import {
    describe, expect, it,
} from 'vitest';

import { runCommand } from './runCommand';

describe('runCommand', () => {
    it('returns stdout, stderr and the exit code', async () => {
        const runCommandResult = runCommand({
            argv: [
                '/bin/sh',
                '-c',
                'printf out; printf err >&2; exit 3',
            ],
            deadlineMs: 5000,
            maxOutputBytes: 1024,
        });

        await expect(runCommandResult).resolves.toEqual({
            exitCode: 3,
            signal: null,
            stdout: 'out',
            stderr: 'err',
            outputTruncated: false,
            deadlineExceeded: false,
        });
    });

    it('keeps at most maxOutputBytes of each stream', async () => {
        const result = await runCommand({
            argv: [
                '/bin/sh',
                '-c',
                'printf 0123456789; printf abcdefghij >&2',
            ],
            deadlineMs: 5000,
            maxOutputBytes: 4,
        });

        expect(result.stdout).toBe('0123');
        expect(result.stderr).toBe('abcd');
        expect(result.outputTruncated).toBe(true);
        expect(result.stdoutTail).toBe('0123456789');
    });

    it('keeps the last preview-sized run of stdout code points after reaching the output limit', async () => {
        const maxOutputBytes = 1024 * 1024;
        const tail = '🙂'.repeat(NODE_SHELL_STDOUT_PREVIEW_CHARACTERS);
        const result = await runCommand({
            argv: [
                process.execPath,
                '-e',
                'process.stdout.write("x".repeat(Number(process.argv[1])) + "🙂" + process.argv[2]);',
                String(maxOutputBytes),
                tail,
            ],
            deadlineMs: 5000,
            maxOutputBytes,
        });

        expect(result.stdout).toHaveLength(maxOutputBytes);
        expect(result.outputTruncated).toBe(true);
        expect(result.stdoutTail).toBe(tail);
    });

    it('omits a stdout tail when only stderr was truncated', async () => {
        const result = await runCommand({
            argv: [
                '/bin/sh',
                '-c',
                'printf out; printf abcdefghij >&2',
            ],
            deadlineMs: 5000,
            maxOutputBytes: 4,
        });

        expect(result.stdout).toBe('out');
        expect(result.outputTruncated).toBe(true);
        expect(result).not.toHaveProperty('stdoutTail');
    });

    it('kills the process at the deadline', async () => {
        const result = await runCommand({
            argv: [
                '/bin/sh',
                '-c',
                'exec sleep 10',
            ],
            deadlineMs: 50,
            maxOutputBytes: 1024,
        });

        expect(result.deadlineExceeded).toBe(true);
        expect(result.signal).toBe('SIGKILL');
        expect(result.exitCode).toBeNull();
    });

    it('ends at the deadline even when a descendant keeps the output open', async () => {
        const startedAt = Date.now();
        const result = await runCommand({
            argv: [
                '/bin/sh',
                '-c',
                'sleep 10 & setsid sleep 10 & exec sleep 10',
            ],
            deadlineMs: 100,
            maxOutputBytes: 1024,
        });

        expect(result.deadlineExceeded).toBe(true);
        expect(Date.now() - startedAt).toBeLessThan(3000);
    });

    it('keeps the output within maxOutputBytes after UTF-8 decoding', async () => {
        const result = await runCommand({
            argv: [
                '/bin/sh',
                '-c',
                'printf \'\\377\\377\\377\\377\\377\\377\'',
            ],
            deadlineMs: 5000,
            maxOutputBytes: 6,
        });

        const byteLengthResult = Buffer.byteLength(result.stdout);
        const decodedOutput = '\uFFFD'.repeat(6);

        expect(byteLengthResult).toBeLessThanOrEqual(6);
        expect(result.stdout).toBe('\uFFFD\uFFFD');
        expect(result.outputTruncated).toBe(true);
        expect(result.stdoutTail).toBe(decodedOutput);
    });

    it('rejects when the program does not exist', async () => {
        const runCommandResult = runCommand({
            argv: ['/nonexistent/program'],
            deadlineMs: 5000,
            maxOutputBytes: 1024,
        });

        await expect(runCommandResult).rejects.toMatchObject({ code: 'ENOENT' });
    });
});
