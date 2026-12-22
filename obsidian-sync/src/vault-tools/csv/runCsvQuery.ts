import { join, dirname } from 'node:path';
import { createRequire } from 'node:module';

import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { hasOwnProperty } from 'senaev-utils/src/utils/Object/hasOwnProperty/hasOwnProperty';

import { runQueryWorker } from '../queryWorker/runQueryWorker';

export type CsvQueryInput = {
    tables: { name: string; expectedHash?: string | null; paramsText?: string; sources: { path: string; text: string; hash: string | null; size: number }[] }[];
    sql: string;
    params: (string | null)[];
    maxRows: number;
};

export type CsvQueryResult = {
    columns: { name: string; declaredType: string | null }[];
    rows: (string | number | null)[][];
    sources: { table: string; path: string; hash: string | null; size: number; records: number }[];
    mutation?: { path: string; table: string; csv: string; affectedRows: number; schemaChanged: boolean; records: number };
    truncated: boolean;
    truncationReason: 'row_limit' | 'byte_limit' | null;
};

/** Keep synchronous SQLite off the server event loop; always reap before releasing admission. */
export async function runCsvQuery(input: CsvQueryInput, execution: CommandExecution): Promise<CsvQueryResult> {
    const csvParseEntry = createRequire(__filename).resolve('csv-parse/sync');
    const csvParseCjsPath = dirname(csvParseEntry);
    const csvParseDistPath = dirname(csvParseCjsPath);

    const parser = dirname(csvParseDistPath);
    const csvStringifyEntry = createRequire(__filename).resolve('csv-stringify/sync');
    const csvStringifyCjsPath = dirname(csvStringifyEntry);
    const csvStringifyDistPath = dirname(csvStringifyCjsPath);

    const stringifier = dirname(csvStringifyDistPath);
    const writable = input.tables.some((table) => hasOwnProperty(table, 'expectedHash'));

    return await runQueryWorker<CsvQueryResult>({
        worker: join(__dirname, 'queryWorker.cjs'),
        readablePaths: [
            join(__dirname, '..', 'queryWorker', 'allowedSqlFunctions.cjs'),
            join(__dirname, '..', 'queryWorker', 'quoteSqlIdentifier.cjs'),
            parser,
            stringifier,
        ],
        input,
        maxOutputBytes: writable ? 65000000 : 263000,
        label: 'CSV query',
        execution,
    });
}
