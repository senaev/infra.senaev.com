import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';

import {
    NODE_SHELL_STDOUT_PREVIEW_CHARACTERS, type NodeShellExecution, type NodeShellExecutionOutput,
} from 'senaev-utils/src/nodeShell/nodeShellContract';

// Save four bytes per character, plus up to three bytes from a character split at the start.
const STDOUT_TAIL_BYTES = 4 * NODE_SHELL_STDOUT_PREVIEW_CHARACTERS + 3;

export type CommandResult = NodeShellExecutionOutput & Pick<NodeShellExecution, 'stdoutTail'> & {
    /** node-shell killed the local process at `deadlineMs`. */
    deadlineExceeded: boolean;
};

type OutputBuffer = {
    chunks: Buffer[];
    size: number;
    truncated: boolean;
};

// Invalid bytes decode to the longer U+FFFD, so the limit is applied again after decoding.
function decodeWithin(buffer: OutputBuffer, maxBytes: number): { text: string; truncated: boolean } {
    const text = Buffer.concat(buffer.chunks).toString('utf8');
    const encoded = Buffer.from(text, 'utf8');

    if (encoded.length <= maxBytes) {
        return {
            text,
            truncated: false,
        };
    }

    // StringDecoder holds back an incomplete last character, so the text ends on a whole one.
    const decoder = new StringDecoder('utf8');
    const truncatedBytes = encoded.subarray(0, maxBytes);

    return {
        text: decoder.write(truncatedBytes),
        truncated: true,
    };
}

// At the deadline, kill the whole process group (nsenter forks) and stop reading the output.
export function runCommand({
    argv, deadlineMs, maxOutputBytes,
}: {
    argv: readonly string[];
    deadlineMs: number;
    maxOutputBytes: number;
}): Promise<CommandResult> {
    const [
        file,
        ...args
    ] = argv;

    if (file === undefined) {
        return Promise.reject(new Error('Empty argv'));
    }

    return new Promise((resolve, reject) => {
        const child = spawn(file, args, {
            detached: true,
            stdio: [
                'ignore',
                'pipe',
                'pipe',
            ],
        });
        const stdout: OutputBuffer = {
            chunks: [],
            size: 0,
            truncated: false,
        };
        const stderr: OutputBuffer = {
            chunks: [],
            size: 0,
            truncated: false,
        };
        const stdoutTail = Buffer.alloc(STDOUT_TAIL_BYTES);
        let stdoutTailSize = 0;
        let deadlineExceeded = false;

        const collect = (buffer: OutputBuffer) => {
            return (chunk: Buffer) => {
                const room = maxOutputBytes - buffer.size;

                if (chunk.length > room) {
                    buffer.truncated = true;
                }

                if (room > 0) {
                    const kept = chunk.subarray(0, room);

                    buffer.chunks.push(kept);
                    buffer.size += kept.length;
                }
            };
        };

        const collectStdout = collect(stdout);

        child.stdout.on('data', (chunk: Buffer) => {
            collectStdout(chunk);

            const chunkTail = chunk.subarray(-STDOUT_TAIL_BYTES);
            const previousBytes = Math.min(stdoutTailSize, STDOUT_TAIL_BYTES - chunkTail.length);

            stdoutTail.copyWithin(0, stdoutTailSize - previousBytes, stdoutTailSize);
            chunkTail.copy(stdoutTail, previousBytes);
            stdoutTailSize = previousBytes + chunkTail.length;
        });
        const collectStderr = collect(stderr);

        child.stderr.on('data', collectStderr);

        const timer = setTimeout(() => {
            deadlineExceeded = true;

            try {
                if (child.pid === undefined) {
                    throw new Error('No pid');
                }

                process.kill(-child.pid, 'SIGKILL');
            } catch {
                child.kill('SIGKILL');
            }

            child.stdout.destroy();
            child.stderr.destroy();
        }, deadlineMs);

        child.once('error', (error) => {
            clearTimeout(timer);
            reject(error);
        });

        child.once('close', (exitCode, signal) => {
            clearTimeout(timer);

            const stdoutText = decodeWithin(stdout, maxOutputBytes);
            const stderrText = decodeWithin(stderr, maxOutputBytes);
            const stdoutTruncated = stdout.truncated || stdoutText.truncated;

            resolve({
                exitCode,
                signal,
                stdout: stdoutText.text,
                stderr: stderrText.text,
                outputTruncated: stdoutTruncated || stderr.truncated || stderrText.truncated,
                ...(stdoutTruncated && {
                    stdoutTail: [...stdoutTail.toString('utf8', 0, stdoutTailSize)]
                        .slice(-NODE_SHELL_STDOUT_PREVIEW_CHARACTERS).join(''),
                }),
                deadlineExceeded,
            });
        });
    });
}
