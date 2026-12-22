import { join } from 'node:path';

import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';

import { runQueryWorker } from '../queryWorker/runQueryWorker';

export type SqliteQueryInput = {
    /** Each database image is attached in memory under its schema name. */
    databases: { name: string; base64: string }[];
    /** The schema name that INSERT/UPDATE/DELETE may change, or null for a read. */
    writable: string | null;
    sql: string;
    params: (string | null)[];
    maxRows: number;
};

export type SqliteQueryResult = {
    columns: { name: string; declaredType: string | null }[];
    rows: (string | number | null)[][];
    truncated: boolean;
    truncationReason: 'row_limit' | 'byte_limit' | null;
    /** Rows changed by an edit; null for a statement that returns rows. */
    affectedRows: number | null;
    /** The edited database image (base64), or null when nothing changed. */
    database: string | null;
};

export async function runSqliteQuery(input: SqliteQueryInput, execution: CommandExecution): Promise<SqliteQueryResult> {
    return await runQueryWorker<SqliteQueryResult>({
        worker: join(__dirname, 'sqliteQueryWorker.cjs'),
        readablePaths: [
            join(__dirname, '..', 'queryWorker', 'allowedSqlFunctions.cjs'),
            join(__dirname, '..', 'queryWorker', 'quoteSqlIdentifier.cjs'),
        ],
        input,
        maxOutputBytes: input.writable === null ? 263000 : 65000000,
        label: 'SQLite query',
        execution,
    });
}
