import { CommandError } from 'senaev-utils/src/commands/CommandError';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';

export type WorkerReply<Result> = { error?: string; result?: Result };

/**
 * Runs the `execute` engine of a query worker in the test process. Input and reply cross the same
 * JSON boundary as with the subprocess of runQueryWorker.
 */
export async function runQueryWorkerInProcess<Result>({
    execute, input, label, execution,
}: {
    execute: (input: unknown) => WorkerReply<Result>;
    input: unknown;
    /** Names the engine in error messages, e.g. `SQLite query`. */
    label: string;
    execution: CommandExecution;
}): Promise<Result> {
    execution.throwIfAborted();
    await execution.checkpoint();

    const inputJson = JSON.stringify(input);
    const inputCopy: unknown = JSON.parse(inputJson);
    const reply = execute(inputCopy);
    const replyJson = JSON.stringify(reply);
    const { error, result } = JSON.parse(replyJson) as WorkerReply<Result>;

    if (error !== undefined || result === undefined) {
        throw new CommandError('invalid_arguments', error ?? `${label} returned an invalid result`);
    }

    return result;
}
