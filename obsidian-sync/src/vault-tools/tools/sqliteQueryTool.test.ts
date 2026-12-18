import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

import {
    afterEach, expect, it,
} from 'vitest';

import { createTestVault, type TestVault } from '../createTestVault.test-util';

import { sqliteQueryTool } from './sqliteQueryTool';

const SCHEMA = `
CREATE TABLE transactions (
    id INTEGER PRIMARY KEY,
    occurred TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    category TEXT NOT NULL CHECK (category <> '')
) STRICT;`;

/** Node 24.22 has `serialize()`, but @types/node does not declare it yet. */
type SerializableDatabase = DatabaseSync & { serialize: () => Uint8Array };

/** An in-memory database image, as a file of the vault would hold it. */
function database(sql: string): Uint8Array {
    const db = new DatabaseSync(':memory:') as SerializableDatabase;

    db.exec(SCHEMA + sql);
    const bytes = db.serialize();

    db.close();

    return bytes;
}

const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const y2024 = database('INSERT INTO transactions VALUES (1, \'2024-03-01\', -1250, \'Food / Groceries\');');
const y2025 = database('INSERT INTO transactions VALUES (1, \'2025-07-21\', -7500, \'Housing / Utilities\'), (2, \'2025-07-22\', 300000, \'Income / Payroll\');');
const y2024Hash = hash(y2024);
const y2025Hash = hash(y2025);
let vault: TestVault | undefined;

afterEach(async () => {
    await vault?.remove();
    vault = undefined;
});

/** SHA-256 of a file of the test vault, as it is on disk now. */
async function fileHash(relativePath: string) {
    const absolutePath = vault!.path(relativePath);
    const bytes = await readFile(absolutePath);

    return hash(bytes);
}

async function createVault() {
    vault = await createTestVault({
        'finances/2024.sqlite': y2024,
        'finances/2025.sqlite': y2025,
        'notes.md': '# Notes\n',
    });

    return vault;
}

const both = [
    {
        name: 'y2024',
        path: 'finances/2024.sqlite',
    },
    {
        name: 'y2025',
        path: 'finances/2025.sqlite',
    },
];

it('reads typed values across several databases with their hashes', async () => {
    const { config } = await createVault();
    const result = await sqliteQueryTool(config, {
        databases: both,
        sql: 'SELECT occurred, amount_cents, typeof(amount_cents) FROM y2024.transactions UNION ALL SELECT occurred, amount_cents, typeof(amount_cents) FROM y2025.transactions WHERE amount_cents < ? ORDER BY occurred',
        params: ['0'],
    });

    expect(result).toMatchObject({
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
        changed: false,
        affectedRows: null,
        hashes: [
            {
                path: 'finances/2024.sqlite',
                hash: y2024Hash,
            },
            {
                path: 'finances/2025.sqlite',
                hash: y2025Hash,
            },
        ],
    });
});

it('reads the schema of a database', async () => {
    const { config } = await createVault();
    const result = await sqliteQueryTool(config, {
        databases: [both[1]],
        sql: 'SELECT type, name FROM y2025.sqlite_schema',
    });

    expect(result.rows).toEqual([
        [
            'table',
            'transactions',
        ],
    ]);
    expect(result.hash).toBe(y2025Hash);
});

it('saves an edit of the database with expectedHash and returns its new hash', async () => {
    const { config } = await createVault();
    const result = await sqliteQueryTool(config, {
        databases: [
            both[0],
            {
                ...both[1],
                expectedHash: y2025Hash,
            },
        ],
        sql: 'UPDATE y2025.transactions SET category = (SELECT category FROM y2024.transactions WHERE id = 1) WHERE id = ?',
        params: ['1'],
    });
    const savedHash = await fileHash('finances/2025.sqlite');

    expect(result).not.toHaveProperty('hash');
    expect(result).toMatchObject({
        affectedRows: 1,
        changed: true,
        hashes: [
            {
                path: 'finances/2024.sqlite',
                hash: y2024Hash,
            },
            {
                path: 'finances/2025.sqlite',
                hash: savedHash,
            },
        ],
    });
    const read = await sqliteQueryTool(config, {
        databases: [both[1]],
        sql: 'SELECT category FROM y2025.transactions WHERE id = 1',
    });

    expect(read.rows).toEqual([['Food / Groceries']]);
    const otherHash = await fileHash('finances/2024.sqlite');

    expect(otherHash).toBe(y2024Hash);
});

it('keeps the file when an edit changes no rows', async () => {
    const { config } = await createVault();
    const result = await sqliteQueryTool(config, {
        databases: [
            {
                ...both[1],
                expectedHash: y2025Hash,
            },
        ],
        sql: 'DELETE FROM y2025.transactions WHERE id = 99',
    });
    const savedHash = await fileHash('finances/2025.sqlite');

    expect(result).toMatchObject({
        affectedRows: 0,
        changed: false,
        hash: y2025Hash,
    });
    expect(savedHash).toBe(y2025Hash);
});

it('saves an edit through a view whose INSTEAD OF trigger writes the table', async () => {
    const withView = database(`
CREATE VIEW income AS SELECT id, occurred, amount_cents FROM transactions;
CREATE TRIGGER income_insert INSTEAD OF INSERT ON income BEGIN
    INSERT INTO transactions VALUES (NEW.id, NEW.occurred, NEW.amount_cents, 'Income / Other');
END;`);

    vault = await createTestVault({ 'finances/view.sqlite': withView });
    const result = await sqliteQueryTool(vault.config, {
        databases: [
            {
                name: 'v',
                path: 'finances/view.sqlite',
                expectedHash: hash(withView),
            },
        ],
        sql: 'INSERT INTO v.income VALUES (1, \'2025-08-01\', 1000)',
    });

    expect(result).toMatchObject({ changed: true });
    const read = await sqliteQueryTool(vault.config, {
        databases: [
            {
                name: 'v',
                path: 'finances/view.sqlite',
            },
        ],
        sql: 'SELECT category FROM v.transactions',
    });

    expect(read.rows).toEqual([['Income / Other']]);
});

it.each([
    {
        sql: 'UPDATE y2025.transactions SET category = \'\' WHERE id = 1',
        expectedHash: y2025Hash,
        error: 'SQL edit rejected: CHECK constraint failed',
    },
    {
        sql: 'INSERT INTO y2025.transactions VALUES (1, \'2025-07-23\', 0, \'Food / Groceries\')',
        expectedHash: y2025Hash,
        error: 'SQL edit rejected: UNIQUE constraint failed: transactions.id',
    },
    {
        sql: 'DELETE FROM y2025.transactions RETURNING id',
        expectedHash: y2025Hash,
        error: 'Edits with RETURNING are unsupported',
    },
    {
        sql: 'DELETE FROM y2025.transactions',
        expectedHash: 'f'.repeat(64),
        error: 'Database changed',
    },
])('rejects $sql with "$error" and keeps the file', async ({
    sql, expectedHash, error,
}) => {
    const { config } = await createVault();
    const result = sqliteQueryTool(config, {
        databases: [
            {
                ...both[1],
                expectedHash,
            },
        ],
        sql,
    });

    await expect(result).rejects.toThrow(error);
    const savedHash = await fileHash('finances/2025.sqlite');

    expect(savedHash).toBe(y2025Hash);
});

it('denies an edit when no database has expectedHash', async () => {
    const { config } = await createVault();
    const result = sqliteQueryTool(config, {
        databases: both,
        sql: 'DELETE FROM y2025.transactions',
    });

    await expect(result).rejects.toThrow('SQL rejected: not authorized');
});

it.each([
    'DELETE FROM y2024.transactions',
    'INSERT INTO y2024.transactions SELECT * FROM y2025.transactions',
    'PRAGMA y2025.journal_mode',
    'ATTACH \'/tmp/other.sqlite\' AS other',
    'CREATE TABLE y2025.other (x INTEGER)',
    'DROP TABLE y2025.transactions',
    'SELECT load_extension(\'x\')',
    'SELECT 1; SELECT 2',
    'VACUUM y2025',
    'REINDEX y2025.transactions',
    'BEGIN',
])('denies %s', async (sql) => {
    const { config } = await createVault();
    const result = sqliteQueryTool(config, {
        databases: [
            both[0],
            {
                ...both[1],
                expectedHash: y2025Hash,
            },
        ],
        sql,
    });

    await expect(result).rejects.toBeInstanceOf(Error);
    const hashes = [
        await fileHash('finances/2024.sqlite'),
        await fileHash('finances/2025.sqlite'),
    ];

    expect(hashes).toEqual([
        y2024Hash,
        y2025Hash,
    ]);
});

it('rejects files that are not SQLite databases in rollback-journal mode', async () => {
    const wal = Uint8Array.from(y2025);

    wal[18] = 2;
    wal[19] = 2;
    vault = await createTestVault({
        'wal.sqlite': wal,
        'text.db': 'not a database',
    });
    const walResult = sqliteQueryTool(vault.config, {
        databases: [
            {
                name: 'w',
                path: 'wal.sqlite',
            },
        ],
        sql: 'SELECT 1',
    });

    await expect(walResult).rejects.toThrow('WAL mode');
    const textResult = sqliteQueryTool(vault.config, {
        databases: [
            {
                name: 't',
                path: 'text.db',
            },
        ],
        sql: 'SELECT 1',
    });

    await expect(textResult).rejects.toThrow('not a SQLite 3 database');
});

it.each([
    [
        'a reserved name',
        [
            {
                name: 'main',
                path: 'finances/2025.sqlite',
            },
        ],
    ],
    [
        'another extension',
        [
            {
                name: 'n',
                path: 'notes.md',
            },
        ],
    ],
    [
        'two edited databases',
        both.map((entry) => {
            return {
                ...entry,
                expectedHash: 'a'.repeat(64),
            };
        }),
    ],
    [
        'more than 10 databases',
        Array.from({ length: 11 }, (_, index) => {
            return {
                name: `d${index}`,
                path: `d${index}.sqlite`,
            };
        }),
    ],
])('rejects %s', async (_case, databases) => {
    const { config } = await createVault();
    const result = sqliteQueryTool(config, {
        databases,
        sql: 'SELECT 1',
    });

    await expect(result).rejects.toMatchObject({ code: 'invalid_arguments' });
});
