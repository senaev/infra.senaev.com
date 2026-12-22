import { createRequire } from 'node:module';

import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';

import type { SqliteQueryInput, SqliteQueryResult } from '../runSqliteQuery';
import { runQueryWorkerInProcess, type WorkerReply } from '../../queryWorker/test-utils/runQueryWorkerInProcess.test-util';

const { execute } = createRequire(__filename)('../sqliteQueryWorker.cjs') as { execute: (input: unknown) => WorkerReply<SqliteQueryResult> };

/** Runs the engine of sqliteQueryWorker.cjs in the test process; runSqliteQuery.test.ts tests the subprocess. */
export async function runSqliteQueryInProcess(input: SqliteQueryInput, execution: CommandExecution): Promise<SqliteQueryResult> {
    return await runQueryWorkerInProcess({
        execute,
        input,
        label: 'SQLite query',
        execution,
    });
}
