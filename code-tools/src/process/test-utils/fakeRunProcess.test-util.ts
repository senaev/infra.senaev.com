import { vi } from 'vitest';

import type { ProcessResult, RunProcessOptions } from '../runProcess';

import { processResult } from './processResult.test-util';

/** One started process of a fake runProcess; the test decides how it ends. */
export type FakeProcess = {
    command: string;
    args: readonly string[];
    options: RunProcessOptions;
    /** Passes output to the `onOutput` observer, as a running process would. */
    print: (stream: 'stdout' | 'stderr', text: string) => void;
    /** Ends the process with this result. */
    exit: (result?: Partial<ProcessResult>) => void;
    /** Ends a cancelled process: runProcess rejects with the reason of the abort only on close. */
    close: () => void;
};

/** What a fake process does when it starts. */
export type FakeProcessBehavior = (process: FakeProcess) => void;

/** Prints the output of the result, then exits with it. */
export function exitWith(result: Partial<ProcessResult> = {}): FakeProcessBehavior {
    return (process) => {
        if (result.stdout !== undefined && result.stdout !== '') {
            process.print('stdout', result.stdout);
        }

        if (result.stderr !== undefined && result.stderr !== '') {
            process.print('stderr', result.stderr);
        }

        process.exit(result);
    };
}

/** Prints this output, then runs until it is cancelled; it closes at once unless `holdOnAbort`. */
export function runUntilAborted(output: { stdout?: string; stderr?: string } = {}, holdOnAbort = false): FakeProcessBehavior {
    return (process) => {
        if (output.stdout !== undefined) {
            process.print('stdout', output.stdout);
        }

        if (output.stderr !== undefined) {
            process.print('stderr', output.stderr);
        }

        if (!holdOnAbort) {
            process.options.signal?.addEventListener('abort', process.close, { once: true });
        }
    };
}

/**
 * A runProcess that starts no program: each call behaves as the next queued behavior, or
 * exits with no output. Mock '../process/runProcess' with `{ runProcess: fakeRunProcess.runProcess }`.
 */
export function createFakeRunProcess() {
    const behaviors: FakeProcessBehavior[] = [];
    const started: FakeProcess[] = [];

    const runProcess = vi.fn((command: string, args: readonly string[], options: RunProcessOptions): Promise<ProcessResult> => {
        options.signal?.throwIfAborted();

        return new Promise((resolve, reject) => {
            const process: FakeProcess = {
                command,
                args,
                options,
                print: (stream, text) => options.onOutput?.(stream, text),
                exit: (result) => {
                    const completed = processResult(result);

                    resolve(completed);
                },
                close: () => reject(options.signal?.reason),
            };

            started.push(process);
            const behavior = behaviors.shift() ?? exitWith();

            behavior(process);
        });
    });

    return {
        runProcess,
        /** The processes in the order they started. */
        started,
        /** The behaviors of the next processes, in order. */
        next: (...next: FakeProcessBehavior[]) => {
            behaviors.push(...next);
        },
        /** The next processes print the output of these results, then exit with them, in order. */
        nextExits: (...results: Partial<ProcessResult>[]) => {
            for (const result of results) {
                const behavior = exitWith(result);

                behaviors.push(behavior);
            }
        },
        /** The next process runs until it is cancelled, see `runUntilAborted`. */
        nextRunsUntilAborted: (output: { stdout?: string; stderr?: string } = {}, holdOnAbort = false) => {
            const behavior = runUntilAborted(output, holdOnAbort);

            behaviors.push(behavior);
        },
        reset: () => {
            behaviors.length = 0;
            started.length = 0;
            runProcess.mockClear();
        },
    };
}

export const fakeRunProcess = createFakeRunProcess();
