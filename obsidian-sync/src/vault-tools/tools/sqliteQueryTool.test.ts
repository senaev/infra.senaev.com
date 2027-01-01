import { readFile } from 'node:fs/promises';

import {
    afterEach, beforeEach, expect, it,
} from 'vitest';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';

import { createTestVault, type TestVault } from '../createTestVault.test-util';
import { hashBytes } from '../../vault-store/fileBytes';
import { transactionsDatabase } from '../sqlite/test-utils/transactionsDatabase.test-util';

import { sqliteQueryTool } from './sqliteQueryTool';

const PATH = 'finances/transactions.sqlite';
const ARCHIVE = {
    name: 'archive',
    path: 'finances/archive.db',
};
const transactions = transactionsDatabase('INSERT INTO transactions VALUES (1, \'2025-07-21\', -7500, \'Housing / Utilities\'), (2, \'2025-07-22\', 300000, \'Income / Payroll\');');
const archive = transactionsDatabase('INSERT INTO transactions VALUES (1, \'2024-03-01\', -1250, \'Food / Groceries\');');
const HASH = hashBytes(transactions);
const ARCHIVE_HASH = hashBytes(archive);
const wal = Uint8Array.from(transactions);

wal[18] = 2;
wal[19] = 2;

let vault: TestVault;

beforeEach(async () => {
    vault = await createTestVault({
        [PATH]: transactions,
        [ARCHIVE.path]: archive,
        'wal.sqlite': wal,
        'text.db': 'not a database',
        'notes.md': '# Notes\n',
    });
});

afterEach(async () => {
    await vault.remove();
});

async function query(input: JsonObject) {
    return await sqliteQueryTool(vault.config, {
        path: PATH,
        ...input,
    });
}

/** SHA-256 of a file of the test vault, as it is saved now. */
async function fileHash(relativePath: string) {
    const absolutePath = vault.path(relativePath);
    const bytes = await readFile(absolutePath);

    return hashBytes(bytes);
}

it('reads the file together with an attached one', async () => {
    const result = await query({
        attach: [ARCHIVE],
        sql: 'SELECT occurred, amount_cents FROM archive.transactions UNION ALL SELECT occurred, amount_cents FROM transactions WHERE amount_cents < ? ORDER BY occurred',
        params: ['0'],
    });

    expect(result).toMatchObject({
        rows: [
            [
                '2024-03-01',
                -1250,
            ],
            [
                '2025-07-21',
                -7500,
            ],
        ],
        path: PATH,
        hash: HASH,
        size: transactions.byteLength,
        changed: false,
        attached: [
            {
                ...ARCHIVE,
                hash: ARCHIVE_HASH,
                size: archive.byteLength,
            },
        ],
    });
});

it('saves a script of schema and data changes and returns the new hash', async () => {
    const result = await query({
        expectedHash: HASH,
        attach: [ARCHIVE],
        sql: 'CREATE TABLE categories (name TEXT PRIMARY KEY); INSERT INTO categories SELECT category FROM archive.transactions; DROP TABLE transactions; VACUUM',
    });
    const savedHash = await fileHash(PATH);
    const archiveHash = await fileHash(ARCHIVE.path);

    expect(result).toMatchObject({
        changed: true,
        hash: savedHash,
    });
    expect(savedHash).not.toBe(HASH);
    expect(archiveHash).toBe(ARCHIVE_HASH);
    const read = await query({ sql: 'SELECT name FROM categories' });

    expect(read.rows).toEqual([['Food / Groceries']]);
});

it('keeps the file when the SQL changes nothing', async () => {
    const result = await query({
        expectedHash: HASH,
        sql: 'DELETE FROM transactions WHERE id = 99',
    });
    const savedHash = await fileHash(PATH);

    expect(result).toMatchObject({
        changes: 0,
        changed: false,
        hash: HASH,
    });
    expect(savedHash).toBe(HASH);
});

it('creates a database file when expectedHash is null', async () => {
    const path = 'finances/new.sqlite';
    const result = await query({
        path,
        expectedHash: null,
        sql: 'CREATE TABLE notes (text TEXT); INSERT INTO notes VALUES (\'first\')',
    });
    const savedHash = await fileHash(path);

    expect(result).toMatchObject({
        path,
        hash: savedHash,
        changed: true,
    });
    const read = await query({
        path,
        sql: 'SELECT text FROM notes',
    });

    expect(read.rows).toEqual([['first']]);
});

it('creates, changes and reads a compressed database', async () => {
    const path = 'finances/packed.sqlite.gz';
    const created = await query({
        path,
        expectedHash: null,
        sql: 'CREATE TABLE notes (text TEXT); INSERT INTO notes VALUES (\'first\')',
    });
    const changed = await query({
        path,
        expectedHash: created.hash,
        sql: 'INSERT INTO notes VALUES (\'second\')',
    });
    const savedHash = await fileHash(path);
    const read = await query({
        attach: [
            {
                name: 'packed',
                path,
            },
        ],
        sql: 'SELECT text FROM packed.notes',
    });

    // Smaller than one 4 KiB page of the database, so the file is compressed.
    expect(created.size).toBeLessThan(1000);
    expect(changed.hash).toBe(savedHash);
    expect(read.rows).toEqual([
        ['first'],
        ['second'],
    ]);
});

it.each([
    {
        title: 'a change without expectedHash',
        input: { sql: 'DELETE FROM transactions' },
        error: 'readonly database',
    },
    {
        title: 'a stale hash',
        input: {
            sql: 'DELETE FROM transactions',
            expectedHash: 'f'.repeat(64),
        },
        error: 'Database changed',
    },
    {
        title: 'a broken constraint',
        input: {
            sql: 'UPDATE transactions SET category = \'\'',
            expectedHash: HASH,
        },
        error: 'CHECK constraint failed',
    },
    {
        title: 'a change of an attached file',
        input: {
            sql: 'DELETE FROM archive.transactions',
            expectedHash: HASH,
            attach: [ARCHIVE],
        },
        error: 'Attached database archive is read-only',
    },
    {
        title: 'creating a file that exists',
        input: {
            sql: 'CREATE TABLE notes (text TEXT)',
            expectedHash: null,
        },
        error: 'already exists',
    },
    {
        title: 'creating an empty database',
        input: {
            path: 'finances/new.sqlite',
            sql: 'SELECT 1',
            expectedHash: null,
        },
        error: 'The SQL created nothing',
    },
    {
        title: 'a WAL file',
        input: {
            path: 'wal.sqlite',
            sql: 'SELECT 1',
        },
        error: 'WAL mode',
    },
    {
        title: 'a file that is not a database',
        input: {
            path: 'text.db',
            sql: 'SELECT 1',
        },
        error: 'not a SQLite 3 database',
    },
    {
        title: 'another extension',
        input: {
            path: 'notes.md',
            sql: 'SELECT 1',
        },
        error: 'Only .sqlite, .sqlite3, .db, .sqlite.gz files are supported',
    },
    {
        title: 'a reserved name in attach',
        input: {
            sql: 'SELECT 1',
            attach: [
                {
                    ...ARCHIVE,
                    name: 'main',
                },
            ],
        },
        error: 'unique SQL identifiers',
    },
    {
        title: 'more than 9 attached files',
        input: {
            sql: 'SELECT 1',
            attach: Array.from({ length: 10 }, () => ARCHIVE),
        },
        error: 'at most 9 databases',
    },
])('rejects $title and keeps the files', async ({ input, error }) => {
    const result = query(input);

    await expect(result).rejects.toThrow(error);
    const savedHash = await fileHash(PATH);
    const archiveHash = await fileHash(ARCHIVE.path);

    expect(savedHash).toBe(HASH);
    expect(archiveHash).toBe(ARCHIVE_HASH);
});
