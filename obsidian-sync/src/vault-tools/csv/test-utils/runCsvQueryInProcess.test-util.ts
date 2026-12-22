import { createRequire } from 'node:module';

import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';

import type { CsvQueryInput, CsvQueryResult } from '../runCsvQuery';
import { runQueryWorkerInProcess, type WorkerReply } from '../../queryWorker/test-utils/runQueryWorkerInProcess.test-util';

const { execute } = createRequire(__filename)('../queryWorker.cjs') as { execute: (input: unknown) => WorkerReply<CsvQueryResult> };

/** Runs the query engine of queryWorker.cjs in the test process; runCsvQuery.test.ts tests the subprocess. */
export async function runCsvQueryInProcess(input: CsvQueryInput, execution: CommandExecution): Promise<CsvQueryResult> {
    return await runQueryWorkerInProcess({
        execute,
        input,
        label: 'CSV query',
        execution,
    });
}
