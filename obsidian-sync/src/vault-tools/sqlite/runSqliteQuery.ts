import { join } from 'node:path';

import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';

import { runQueryWorker } from '../queryWorker/runQueryWorker';

export type SqliteQueryInput = {
    /** The image (base64) of the database that the SQL works on, loaded as `main`; null starts an empty one. */
    main: string | null;
    /** Other database images, attached read-only under their schema names. */
    attached: { name: string; base64: string }[];
    /** Whether the SQL may change `main`; otherwise it runs with query_only on. */
    writable: boolean;
    /** One statement, or a script of several statements without params. */
    sql: string;
    params: (string | null)[];
    maxRows: number;
};

export type SqliteQueryResult = {
    columns: { name: string; declaredType: string | null }[];
    rows: (string | number | null)[][];
    truncated: boolean;
    truncationReason: 'row_limit' | 'byte_limit' | null;
    /** Rows that the SQL inserted, updated or deleted, including by triggers. */
    changes: number;
    /** The changed image of `main` (base64), or null when it did not change. */
    database: string | null;
};

export async function runSqliteQuery(input: SqliteQueryInput, execution: CommandExecution): Promise<SqliteQueryResult> {
    return await runQueryWorker<SqliteQueryResult>({
        worker: join(__dirname, 'sqliteQueryWorker.cjs'),
        readablePaths: [join(__dirname, '..', 'queryWorker', 'quoteSqlIdentifier.cjs')],
        input,
        maxOutputBytes: input.writable ? 65000000 : 263000,
        label: 'SQLite query',
        execution,
    });
}
