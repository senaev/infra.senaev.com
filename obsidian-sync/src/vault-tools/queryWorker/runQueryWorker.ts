import { spawn } from 'node:child_process';

import { CommandError } from 'senaev-utils/src/commands/CommandError';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';

/**
 * Runs a synchronous SQLite engine in a disposable Node process: the only way to stop a running
 * statement is to kill its process. The child gets a bounded heap, no environment and read access
 * to its own code only; it never opens vault paths. Always reaps before settling.
 */
export async function runQueryWorker<Result>({
    worker, readablePaths, input, maxOutputBytes, label, execution,
}: {
    /** Absolute path of the CommonJS worker. */
    worker: string;
    /** Files and folders the worker may read besides itself: its own dependencies. */
    readablePaths: string[];
    input: unknown;
    maxOutputBytes: number;
    /** Names the engine in error messages, e.g. `SQLite query`. */
    label: string;
    execution: CommandExecution;
}): Promise<Result> {
    execution.throwIfAborted();
    const child = spawn(process.execPath, [
        '--permission',
        `--allow-fs-read=${worker}`,
        ...readablePaths.map((path) => `--allow-fs-read=${path}`),
        '--max-old-space-size=64',
        '--disable-proto=throw',
        worker,
    ], {
        env: {
            NODE_NO_WARNINGS: '1',
            DD_INSTRUMENT_SERVICE_WITH_APM: 'false',
        },
        stdio: [
            'pipe',
            'pipe',
            'ignore',
        ],
    });

    return await new Promise((resolve, reject) => {
        let output = '';
        let outputBytes = 0;
        let failure: unknown;
        const stop = (error: unknown) => {
            failure ??= error;
            child.kill('SIGKILL');
        };
        const abort = () => stop(execution.signal.reason);
        const timer = setTimeout(() => stop(new CommandError('command_failed', `${label} exceeded its 5 second deadline`)), 5000);

        execution.signal.addEventListener('abort', abort, { once: true });
        child.stdout.setEncoding('utf8');
        child.stdout.on('data', (chunk: string) => {
            output += chunk;
            outputBytes += Buffer.byteLength(chunk);
            if (outputBytes > maxOutputBytes) {
                stop(new CommandError('command_failed', `${label} exceeded its output limit`));
            }
        });
        child.stdin.on('error', () => stop(new CommandError('command_failed', `${label} subprocess closed its input`)));
        child.on('error', (error) => {
            failure ??= error;
        });
        child.on('close', (code) => {
            clearTimeout(timer);
            execution.signal.removeEventListener('abort', abort);
            if (failure !== undefined) {
                reject(failure);

                return;
            }

            if (code !== 0) {
                reject(new CommandError('command_failed', `${label} subprocess failed or exceeded resource limits`));

                return;
            }

            try {
                const reply = JSON.parse(output) as { error?: string; result?: Result };

                if (reply.error !== undefined || reply.result === undefined) {
                    throw new CommandError('invalid_arguments', reply.error ?? `${label} returned an invalid result`);
                }

                resolve(reply.result);
            } catch (error) {
                reject(error);
            }
        });
        if (execution.signal.aborted) {
            abort();
        } else {
            const inputJson = JSON.stringify(input);

            child.stdin.end(inputJson);
        }
    });
}
