import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';

import { expect, it } from 'vitest';

import type { SqliteQueryInput, SqliteQueryResult } from './runSqliteQuery';

type WorkerReply = { error?: string; result?: SqliteQueryResult };

// The engine runs in the test process; runSqliteQuery.test.ts covers the subprocess.
const { execute } = createRequire(__filename)('./sqliteQueryWorker.cjs') as { execute: (input: SqliteQueryInput) => WorkerReply };

const SCHEMA = `
CREATE TABLE transactions (
    id INTEGER PRIMARY KEY,
    occurred TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    category TEXT NOT NULL CHECK (category <> '')
) STRICT;`;

/** Node 24.22 has `serialize()` and `deserialize()`, but @types/node does not declare them yet. */
type SerializableDatabase = DatabaseSync & {
    serialize: () => Uint8Array;
    deserialize: (bytes: Uint8Array) => void;
};

/** A database image in base64, as the tool sends it to the worker. */
function image(sql: string): string {
    const db = new DatabaseSync(':memory:') as SerializableDatabase;

    db.exec(SCHEMA + sql);
    const bytes = db.serialize();

    db.close();

    return Buffer.from(bytes).toString('base64');
}

/** Runs SQL against a returned image, to see what the edit saved. */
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
const databases = [
    {
        name: 'y2024',
        base64: y2024,
    },
    {
        name: 'y2025',
        base64: y2025,
    },
];

function run(sql: string, options: Partial<SqliteQueryInput> = {}) {
    return execute({
        databases,
        writable: null,
        sql,
        params: [],
        maxRows: 200,
        ...options,
    });
}

it('reads typed values across the attached databases', () => {
    const reply = run('SELECT occurred, amount_cents, typeof(amount_cents) FROM y2024.transactions UNION ALL SELECT occurred, amount_cents, typeof(amount_cents) FROM y2025.transactions WHERE amount_cents < ? ORDER BY occurred', { params: ['0'] });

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
            affectedRows: null,
            database: null,
        },
    });
});

it('quotes a schema name instead of running SQL from it', () => {
    const name = 'odd"; PRAGMA query_only=ON; --';
    const reply = run('UPDATE "odd""; PRAGMA query_only=ON; --".transactions SET amount_cents = 0', {
        databases: [
            {
                name,
                base64: y2024,
            },
        ],
        writable: name,
    });

    expect(reply.result).toMatchObject({ affectedRows: 1 });
    const edited = reply.result!.database!;
    const rows = readImage(edited, 'SELECT amount_cents FROM transactions');

    expect(rows).toEqual([{ amount_cents: 0 }]);
});

it('hides the message of a trigger RAISE, which can hold stored values', () => {
    const withTrigger = image(`
CREATE TRIGGER keep BEFORE DELETE ON transactions BEGIN
    SELECT RAISE(ABORT, 'constraint failed: ' || OLD.category);
END;
INSERT INTO transactions VALUES (1, '2025-07-21', -7500, 'Housing / Utilities');`);
    const reply = run('DELETE FROM t.transactions', {
        databases: [
            {
                name: 't',
                base64: withTrigger,
            },
        ],
        writable: 't',
    });

    expect(reply).toEqual({ error: 'Query rejected during SQL edit execution; check the SQL, parameters and resource limits' });
});

it('reads the schema and stops at maxRows', () => {
    const reply = run('SELECT type, name FROM y2025.sqlite_schema UNION ALL SELECT \'row\', occurred FROM y2025.transactions', { maxRows: 2 });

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

it('returns the edited image of the writable database', () => {
    const reply = run('UPDATE y2025.transactions SET category = (SELECT category FROM y2024.transactions WHERE id = 1) WHERE id = ?', {
        writable: 'y2025',
        params: ['1'],
    });

    expect(reply.result).toMatchObject({ affectedRows: 1 });
    const rows = readImage(reply.result!.database!, 'SELECT category FROM transactions WHERE id = 1');

    expect(rows).toEqual([{ category: 'Food / Groceries' }]);
});

it('returns no image when an edit changes no rows', () => {
    const reply = run('DELETE FROM y2025.transactions WHERE id = 99', { writable: 'y2025' });

    expect(reply.result).toMatchObject({
        affectedRows: 0,
        database: null,
    });
});

it('returns the image when an INSTEAD OF trigger of a view writes the table', () => {
    const withView = image(`
CREATE VIEW income AS SELECT id, occurred, amount_cents FROM transactions;
CREATE TRIGGER income_insert INSTEAD OF INSERT ON income BEGIN
    INSERT INTO transactions VALUES (NEW.id, NEW.occurred, NEW.amount_cents, 'Income / Other');
END;`);
    const reply = execute({
        databases: [
            {
                name: 'v',
                base64: withView,
            },
        ],
        writable: 'v',
        sql: 'INSERT INTO v.income VALUES (1, \'2025-08-01\', 1000)',
        params: [],
        maxRows: 200,
    });
    const rows = readImage(reply.result!.database!, 'SELECT category FROM transactions');

    expect(rows).toEqual([{ category: 'Income / Other' }]);
});

it.each([
    {
        sql: 'UPDATE y2025.transactions SET category = \'\' WHERE id = 1',
        error: 'SQL edit rejected: CHECK constraint failed',
    },
    {
        sql: 'INSERT INTO y2025.transactions VALUES (1, \'2025-07-23\', 0, \'Food / Groceries\')',
        error: 'SQL edit rejected: UNIQUE constraint failed: transactions.id',
    },
    {
        sql: 'DELETE FROM y2025.transactions RETURNING id',
        error: 'Edits with RETURNING are unsupported',
    },
    {
        sql: 'SELECT 1; SELECT 2',
        error: 'Exactly one SQL statement is required',
    },
    {
        sql: 'VACUUM y2025',
        error: 'Only SELECT, INSERT, UPDATE and DELETE statements are supported',
    },
])('rejects $sql with "$error"', ({ sql, error }) => {
    const reply = run(sql, { writable: 'y2025' });

    expect(reply.error).toContain(error);
});

it.each([
    'DELETE FROM y2024.transactions',
    'INSERT INTO y2024.transactions SELECT * FROM y2025.transactions',
    'PRAGMA y2025.journal_mode',
    'ATTACH \'/tmp/other.sqlite\' AS other',
    'CREATE TABLE y2025.other (x INTEGER)',
    'DROP TABLE y2025.transactions',
    'SELECT load_extension(\'x\')',
    'REINDEX y2025.transactions',
    'BEGIN',
])('denies %s', (sql) => {
    const reply = run(sql, { writable: 'y2025' });

    expect(reply).toEqual({ error: expect.stringMatching(/^(SQL rejected|Only SELECT)/) });
});

it('denies any edit when no database is writable', () => {
    const reply = run('DELETE FROM y2025.transactions');

    expect(reply).toEqual({ error: 'SQL rejected: not authorized' });
});
