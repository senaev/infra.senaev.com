import { DatabaseSync } from 'node:sqlite';

import {
    describe, expect, it,
} from 'vitest';

import type { SerializableDatabase } from '../vault-tools/sqlite/SerializableDatabase';

import { convertTransactions, type TransactionDatabases } from './convertTransactions';
import {
    csvRow, trickyYears, yearCsv,
} from './test-utils/transactionsCsv.test-util';
import { verifyTransactions } from './verifyTransactions';

/** Runs SQL on one of the images and returns the changed image. */
function changeDatabase(bytes: Uint8Array, sql: string) {
    const db = new DatabaseSync(':memory:') as SerializableDatabase;

    db.deserialize(bytes);
    db.exec(sql);
    const changed = db.serialize();

    db.close();

    return changed;
}

function query(bytes: Uint8Array, sql: string) {
    const db = new DatabaseSync(':memory:') as SerializableDatabase;

    db.deserialize(bytes);
    const rows = db.prepare(sql).all();

    db.close();

    return rows;
}

describe('convertTransactions', () => {
    it('keeps every cell, the repeated payment and the order of the rows', () => {
        const files = trickyYears();
        const databases = convertTransactions(files);
        const years = verifyTransactions(files, databases);

        expect(years).toEqual([
            {
                year: '2021',
                rows: 3,
                sameBytes: true,
            },
            {
                year: '2022',
                rows: 1,
                sameBytes: true,
            },
        ]);
    });

    it('stores cents, blanks as NULL, and higher ids for later rows', () => {
        const files = trickyYears();
        const {
            transactions, oldComments, newComments,
        } = convertTransactions(files);
        const rows = query(transactions, 'SELECT id, amount_cents, balance_cents, card_last4, source_record, category FROM transactions_view ORDER BY id');

        expect(rows[0]).toEqual({
            id: 1,
            amount_cents: -5,
            balance_cents: 0,
            card_last4: '0042',
            source_record: 1,
            category: 'Food / Groceries',
        });
        expect(rows[3]).toMatchObject({
            id: 4,
            balance_cents: null,
            category: 'Еда',
        });
        const oldRows = query(oldComments, 'SELECT * FROM comments');
        const newRows = query(newComments, 'SELECT * FROM comments');

        expect(oldRows).toEqual([
            {
                transaction_id: 2,
                comment: ' two\nlines, "quoted" ',
            },
        ]);
        expect(newRows).toEqual([
            {
                transaction_id: 4,
                comment: 'проверено',
            },
        ]);
    });

    it('refuses the same source row twice, also with blank page and row numbers', () => {
        const row = csvRow({ source_record: '1' });
        const files = [
            yearCsv('2021', [
                row,
                row,
            ]),
        ];

        expect(() => convertTransactions(files)).toThrow('UNIQUE constraint failed');
    });

    it.each([
        { amount: '1.5' },
        { balance: '1,00' },
        { source_page: '01' },
        { category: '' },
        { transaction_datetime: '02.05.2021' },
    ])('refuses a value that it cannot store exactly: %o', (values) => {
        const row = csvRow({
            source_record: '1',
            ...values,
        });
        const files = [yearCsv('2021', [row])];

        expect(() => convertTransactions(files)).toThrow();
    });

    it('names the place of a broken quote without the text of the cell', () => {
        const { year, text } = yearCsv('2021', [csvRow({ description: 'Metro' })]);
        const files = [
            {
                year,
                text: text.replace('Metro', 'Metro "ticket"'),
            },
        ];

        expect(() => convertTransactions(files)).toThrow(/^2021\.csv is not a valid CSV: INVALID_OPENING_QUOTE at line 2$/);
    });
});

describe('verifyTransactions', () => {
    const files = trickyYears();
    const databases = convertTransactions(files);

    it.each<{ title: string; key: keyof TransactionDatabases; sql: string; error: string }>([
        {
            title: 'a lost row',
            key: 'transactions',
            sql: 'DELETE FROM transactions WHERE id = 1',
            error: '2021: 3 rows in the CSV, 2 in the database',
        },
        {
            title: 'an added row',
            key: 'transactions',
            sql: 'INSERT INTO transactions (transaction_datetime, amount_cents, currency, transaction_type, category, account, import, source_record) VALUES (\'2021-05-03\', 1, \'EUR\', \'expense\', 1, 1, 1, 99)',
            error: '2021: 3 rows in the CSV, 4 in the database',
        },
        {
            title: 'a changed amount',
            key: 'transactions',
            sql: 'UPDATE transactions SET amount_cents = 5 WHERE id = 1',
            error: '2021: row 3 differs in amount',
        },
        {
            title: 'a trimmed description',
            key: 'transactions',
            sql: 'UPDATE transactions SET description = trim(description)',
            error: '2021: row 3 differs in description',
        },
        {
            title: 'a lost comment',
            key: 'newComments',
            sql: 'DELETE FROM comments',
            error: '2022: row 1 differs in agent_comment',
        },
        {
            title: 'a comment in both files',
            key: 'newComments',
            sql: 'INSERT INTO comments VALUES (2, \'again\')',
            error: 'A transaction has two comments',
        },
        {
            title: 'a comment without a transaction',
            key: 'newComments',
            sql: 'INSERT INTO comments VALUES (99, \'lost\')',
            error: 'A comment has no transaction',
        },
    ])('finds $title', ({
        key, sql, error,
    }) => {
        const changed = {
            ...databases,
            [key]: changeDatabase(databases[key], sql),
        };

        expect(() => verifyTransactions(files, changed)).toThrow(error);
    });
});
