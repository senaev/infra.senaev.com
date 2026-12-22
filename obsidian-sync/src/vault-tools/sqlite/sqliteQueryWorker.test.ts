import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';

import { expect, it } from 'vitest';

import type { SqliteQueryInput, SqliteQueryResult } from './runSqliteQuery';
import type { SerializableDatabase } from './SerializableDatabase';
import { transactionsDatabase } from './test-utils/transactionsDatabase.test-util';

type WorkerReply = { error?: string; result?: SqliteQueryResult };

// The engine runs in the test process; runSqliteQuery.test.ts covers the subprocess.
const { execute } = createRequire(__filename)('./sqliteQueryWorker.cjs') as { execute: (input: SqliteQueryInput) => WorkerReply };

/** A database image in base64, as the tool sends it to the worker. */
function image(sql: string): string {
    const bytes = transactionsDatabase(sql);

    return Buffer.from(bytes).toString('base64');
}

/** Runs SQL against a returned image, to see what the change saved. */
function readImage(base64: string, sql: string) {
    const db = new DatabaseSync(':memory:') as SerializableDatabase;
    const bytes = Buffer.from(base64, 'base64');

    db.deserialize(bytes);
    const rows = db.prepare(sql).all();

    db.close();

    return rows;
}

const y2024 = image('INSERT INTO transactions VALUES (1, \'2024-03-01\', -1250, \'Food / Groceries\');');
const y2025 = image('INSERT INTO transactions VALUES (1, \'2025-07-21\', -7500, \'Housing / Utilities\'), (2, \'2025-07-22\', 300000, \'Income / Payroll\');');

function run(sql: string, options: Partial<SqliteQueryInput> = {}) {
    return execute({
        main: y2025,
        attached: [
            {
                name: 'y2024',
                base64: y2024,
            },
        ],
        writable: false,
        sql,
        params: [],
        maxRows: 200,
        ...options,
    });
}

/** Runs SQL that may change `main` and returns the saved rows of `check`. */
function change(sql: string, check: string, options: Partial<SqliteQueryInput> = {}) {
    const reply = run(sql, {
        writable: true,
        ...options,
    });

    expect(reply.error).toBeUndefined();
    const rows = readImage(reply.result!.database!, check);

    return {
        result: reply.result!,
        rows,
    };
}

it('reads typed values from main and the attached databases', () => {
    const reply = run('SELECT occurred, amount_cents, typeof(amount_cents) FROM y2024.transactions UNION ALL SELECT occurred, amount_cents, typeof(amount_cents) FROM transactions WHERE amount_cents < ? ORDER BY occurred', { params: ['0'] });

    expect(reply).toEqual({
        result: {
            columns: [
                {
                    name: 'occurred',
                    declaredType: 'TEXT',
                },
                {
                    name: 'amount_cents',
                    declaredType: 'INTEGER',
                },
                {
                    name: 'typeof(amount_cents)',
                    declaredType: null,
                },
            ],
            rows: [
                [
                    '2024-03-01',
                    -1250,
                    'integer',
                ],
                [
                    '2025-07-21',
                    -7500,
                    'integer',
                ],
            ],
            truncated: false,
            truncationReason: null,
            changes: 0,
            database: null,
        },
    });
});

it('reads the schema and stops at maxRows', () => {
    const reply = run('SELECT type, name FROM sqlite_schema UNION ALL SELECT \'row\', occurred FROM transactions', { maxRows: 2 });

    expect(reply.result).toMatchObject({
        rows: [
            [
                'table',
                'transactions',
            ],
            [
                'row',
                '2025-07-21',
            ],
        ],
        truncated: true,
        truncationReason: 'row_limit',
    });
});

it('allows every built-in function', () => {
    const reply = run('SELECT json_object(\'n\', count(*)), sqlite_version() IS NOT NULL FROM transactions');

    expect(reply.result!.rows).toEqual([
        [
            '{"n":2}',
            1,
        ],
    ]);
});

it.each([
    'DELETE FROM transactions',
    'CREATE TABLE other (x INTEGER)',
    'PRAGMA query_only = OFF',
    'PRAGMA query_only = 0; DELETE FROM transactions',
    'VACUUM',
])('denies a change without writable: %s', (sql) => {
    const reply = run(sql);

    expect(reply.error).toMatch(/^SQLite: (attempt to write a readonly database|not authorized)/);
});

it('returns the changed image of main with the count of changed rows', () => {
    const { result, rows } = change('UPDATE transactions SET category = (SELECT category FROM y2024.transactions WHERE id = 1) WHERE id = ?', 'SELECT category FROM transactions WHERE id = 1', { params: ['1'] });

    expect(result.changes).toBe(1);
    expect(rows).toEqual([{ category: 'Food / Groceries' }]);
});

it('returns no image when a change leaves main as it was', () => {
    const reply = run('DELETE FROM transactions WHERE id = 99', { writable: true });

    expect(reply.result).toMatchObject({
        changes: 0,
        database: null,
    });
});

it('runs a script of schema and data changes', () => {
    const { rows } = change(`
CREATE TABLE categories (name TEXT PRIMARY KEY) STRICT;
INSERT INTO categories SELECT DISTINCT category FROM transactions;
CREATE INDEX transactions_occurred ON transactions (occurred);
ALTER TABLE transactions ADD COLUMN note TEXT;
DROP INDEX transactions_occurred;
PRAGMA user_version = 2;`, 'SELECT (SELECT count(*) FROM categories) AS categories, (SELECT user_version FROM pragma_user_version) AS version');

    expect(rows).toEqual([
        {
            categories: 2,
            version: 2,
        },
    ]);
});

it('returns the rows of RETURNING and saves its change', () => {
    const { result, rows } = change('DELETE FROM transactions WHERE id = 2 RETURNING id', 'SELECT id FROM transactions');

    expect(result.rows).toEqual([[2]]);
    expect(rows).toEqual([{ id: 1 }]);
});

it('runs VACUUM', () => {
    const { rows } = change('DELETE FROM transactions WHERE id = 2; VACUUM', 'SELECT count(*) AS n FROM transactions');

    expect(rows).toEqual([{ n: 1 }]);
});

it('creates a database when there is no main image', () => {
    const { rows } = change('CREATE TABLE notes (text TEXT); INSERT INTO notes VALUES (\'first\')', 'SELECT text FROM notes', {
        main: null,
        attached: [],
    });

    expect(rows).toEqual([{ text: 'first' }]);
});

it('returns the image when an INSTEAD OF trigger of a view writes the table', () => {
    const { rows } = change(`
CREATE VIEW income AS SELECT id, occurred, amount_cents FROM transactions;
CREATE TRIGGER income_insert INSTEAD OF INSERT ON income BEGIN
    INSERT INTO transactions VALUES (NEW.id, NEW.occurred, NEW.amount_cents, 'Income / Other');
END;
INSERT INTO income VALUES (3, '2025-08-01', 1000);`, 'SELECT category FROM transactions WHERE id = 3');

    expect(rows).toEqual([{ category: 'Income / Other' }]);
});

it.each([
    {
        sql: 'UPDATE transactions SET category = \'\' WHERE id = 1',
        error: 'SQLite: CHECK constraint failed: category <> \'\'',
    },
    {
        sql: 'SELECT nosuch FROM transactions',
        error: 'SQLite: no such column: nosuch',
    },
    {
        sql: 'DELETE FROM transactions; SELECT 1 FROM nosuch',
        error: 'SQLite: no such table: nosuch',
    },
    {
        sql: 'DELETE FROM y2024.transactions',
        error: 'Attached database y2024 is read-only; nothing was saved',
    },
    {
        sql: 'ATTACH \'/tmp/other.sqlite\' AS other',
        error: 'SQLite: not authorized',
    },
    {
        sql: 'DETACH y2024',
        error: 'SQLite: not authorized',
    },
    {
        sql: 'SELECT load_extension(\'x\')',
        error: 'SQLite: not authorized',
    },
])('rejects $sql with "$error"', ({ sql, error }) => {
    const reply = run(sql, { writable: true });

    expect(reply).toEqual({ error: expect.stringContaining(error) });
});

it.each([
    'SELECT ? AS value; -- a note; with a semicolon',
    '/* é */ SELECT ? AS value; /* one */ ; /* two\nlines */\n',
    'SELECT ? AS value; /* not closed',
])('runs %j as a single statement', (sql) => {
    const reply = run(sql, { params: ['1'] });

    expect(reply.result?.rows).toEqual([['1']]);
});

it('runs a statement that follows a comment', () => {
    const { rows } = change('DELETE FROM transactions WHERE id = 1; /* then */ DELETE FROM transactions -- all', 'SELECT id FROM transactions');

    expect(rows).toEqual([]);
});

it('rejects params with a script', () => {
    const reply = run('DELETE FROM transactions WHERE id = ?; SELECT 1', {
        writable: true,
        params: ['1'],
    });

    expect(reply).toEqual({ error: 'params work only with a single SQL statement, not with a script' });
});

it('quotes the name of an attached database', () => {
    const reply = run('SELECT count(*) FROM "a""b".transactions', {
        attached: [
            {
                name: 'a"b',
                base64: y2024,
            },
        ],
    });

    expect(reply.result!.rows).toEqual([[1]]);
});
