import { createRequire } from 'node:module';

import { CommandError } from 'senaev-utils/src/commands/CommandError';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';

import type { SqliteQueryInput, SqliteQueryResult } from '../runSqliteQuery';

type WorkerReply = { error?: string; result?: SqliteQueryResult };

const { execute } = createRequire(__filename)('../sqliteQueryWorker.cjs') as { execute: (input: unknown) => WorkerReply };

/**
 * Runs the engine of sqliteQueryWorker.cjs in the test process. Input and reply cross the same
 * JSON boundary as with the subprocess; the subprocess itself is tested in runSqliteQuery.test.ts.
 */
export async function runSqliteQueryInProcess(input: SqliteQueryInput, execution: CommandExecution): Promise<SqliteQueryResult> {
    execution.throwIfAborted();
    await execution.checkpoint();

    const inputJson = JSON.stringify(input);
    const inputCopy: unknown = JSON.parse(inputJson);
    const reply = execute(inputCopy);
    const replyJson = JSON.stringify(reply);
    const { error, result } = JSON.parse(replyJson) as WorkerReply;

    if (error !== undefined || result === undefined) {
        throw new CommandError('invalid_arguments', error ?? 'SQLite query returned an invalid result');
    }

    return result;
}
