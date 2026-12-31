import { spawn } from 'node:child_process';

import { CommandError } from 'senaev-utils/src/commands/CommandError';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import type { Bytes } from 'senaev-utils/src/types/Bytes/Bytes';

const STDERR_TAIL_CHARACTERS = 1000;

/**
 * Runs a program and returns its stdout. Cancelling the execution kills it at once. A failure
 * reports the end of stderr, which ffmpeg and the diarization script use for their errors.
 */
export function runProcess({
    name, file, args, execution, maxStdoutBytes,
}: {
    /** Names the program in the error. */
    name: string;
    file: string;
    args: readonly string[];
    execution: CommandExecution;
    maxStdoutBytes: Bytes;
}): Promise<Buffer> {
    execution.throwIfAborted();

    return new Promise((resolve, reject) => {
        const child = spawn(file, args, {
            stdio: [
                'ignore',
                'pipe',
                'pipe',
            ],
        });
        const stdout: Buffer[] = [];
        let stdoutBytes: Bytes = 0;
        let stderrTail = '';
        let failure: Error | undefined;
        const kill = () => {
            child.kill('SIGKILL');
        };

        execution.signal.addEventListener('abort', kill, { once: true });

        child.stdout.on('data', (chunk: Buffer) => {
            stdoutBytes += chunk.length;
            if (stdoutBytes > maxStdoutBytes) {
                failure ??= new CommandError('command_failed', `${name} printed more than ${maxStdoutBytes} bytes`);
                kill();

                return;
            }

            stdout.push(chunk);
        });
        child.stderr.on('data', (chunk: Buffer) => {
            stderrTail = `${stderrTail}${chunk.toString('utf8')}`.slice(-STDERR_TAIL_CHARACTERS);
        });
        child.once('error', (error) => {
            failure ??= error;
        });
        child.once('close', (exitCode) => {
            execution.signal.removeEventListener('abort', kill);

            if (execution.signal.aborted) {
                reject(execution.signal.reason);

                return;
            }

            if (failure !== undefined) {
                reject(failure);

                return;
            }

            if (exitCode !== 0) {
                reject(new CommandError('command_failed', `${name} failed: ${stderrTail.trim() || `exit code ${exitCode}`}`));

                return;
            }

            const output = Buffer.concat(stdout);

            resolve(output);
        });
    });
}
