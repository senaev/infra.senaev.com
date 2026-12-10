import { createRequire } from 'node:module';

import { CommandError } from 'senaev-utils/src/commands/CommandError';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';

import type { CsvQueryInput, CsvQueryResult } from '../runCsvQuery';

type WorkerReply = { error?: string; result?: CsvQueryResult };

const { execute } = createRequire(__filename)('../queryWorker.cjs') as { execute: (input: unknown) => WorkerReply };

/**
 * Runs the query engine of queryWorker.cjs in the test process. Input and reply cross the same
 * JSON boundary as with the subprocess; the subprocess itself is tested in runCsvQuery.test.ts.
 */
export async function runCsvQueryInProcess(input: CsvQueryInput, execution: CommandExecution): Promise<CsvQueryResult> {
    execution.throwIfAborted();
    await execution.checkpoint();

    const inputJson = JSON.stringify(input);
    const inputCopy: unknown = JSON.parse(inputJson);
    const reply = execute(inputCopy);
    const replyJson = JSON.stringify(reply);
    const { error, result } = JSON.parse(replyJson) as WorkerReply;

    if (error !== undefined || result === undefined) {
        throw new CommandError('invalid_arguments', error ?? 'CSV query returned an invalid result');
    }

    return result;
}
