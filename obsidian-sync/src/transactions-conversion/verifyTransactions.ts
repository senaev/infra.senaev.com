import { DatabaseSync } from 'node:sqlite';

import { stringify } from 'csv-stringify/sync';

import type { SerializableDatabase } from '../vault-tools/sqlite/SerializableDatabase';

import { parseTransactionsCsv, type YearCsv } from './parseTransactionsCsv';
import {
    createCsvRow, CSV_COLUMNS, type CsvRow,
} from './transactionsSchema';

export type VerifiedYear = {
    year: string;
    rows: number;
    /** The CSV written again from the database has the same bytes as the original. */
    sameBytes: boolean;
};

function openDatabase(bytes: Uint8Array) {
    const db = new DatabaseSync(':memory:') as SerializableDatabase;

    db.deserialize(bytes);
    const integrity = db.prepare('PRAGMA integrity_check').get()!;
    const brokenReferences = db.prepare('PRAGMA foreign_key_check').all();

    if (integrity.integrity_check !== 'ok' || brokenReferences.length > 0) {
        throw new Error('The database failed its integrity check');
    }

    return db;
}

function centsToText(cents: unknown) {
    if (cents === null) {
        return '';
    }

    const digits = String(cents).replace('-', '').padStart(3, '0');
    const sign = Number(cents) < 0 ? '-' : '';

    return `${sign}${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

function totalsOfCsv(rows: CsvRow[]) {
    const totals = new Map<string, bigint>();

    for (const {
        account_id: account, currency, amount,
    } of rows) {
        const key = `${account} ${currency}`;
        const digits = amount.replace('.', '');

        totals.set(key, (totals.get(key) ?? 0n) + BigInt(digits));
    }

    return totals;
}

function verifyTotals(db: DatabaseSync, rows: CsvRow[]) {
    const expected = totalsOfCsv(rows);
    const actual = db.prepare('SELECT account_id, currency, sum(amount_cents) AS total FROM transactions_view GROUP BY account_id, currency').all();
    const same = actual.every(({
        account_id: account, currency, total,
    }) => expected.get(`${String(account)} ${String(currency)}`) === BigInt(total as number));

    if (actual.length !== expected.size || !same) {
        throw new Error('The totals per account and currency differ');
    }
}

/**
 * Rebuilds every CSV row from the database and throws unless all of them are the same as in the
 * CSVs: every cell as exact text, in the same order. So no row is lost, added, repeated or changed.
 * Error messages name only the place of a difference, never a value.
 */
export function verifyTransactions(files: YearCsv[], image: Uint8Array): VerifiedYear[] {
    const db = openDatabase(image);
    const rebuilt = new Map<string, CsvRow[]>();

    for (const row of db.prepare('SELECT * FROM transactions_view ORDER BY id DESC').all()) {
        const year = String(row.reporting_datetime).slice(0, 4);
        const values: Record<string, unknown> = {
            ...row,
            amount: centsToText(row.amount_cents),
            balance: centsToText(row.balance_cents),
            original_amount: centsToText(row.original_amount_cents),
        };
        const csvRow = createCsvRow((column) => String(values[column] ?? ''));
        const yearRows = rebuilt.get(year) ?? [];

        yearRows.push(csvRow);
        rebuilt.set(year, yearRows);
    }

    const allRows: CsvRow[] = [];
    const years = files.map((file) => {
        const { year, text } = file;
        const expected = parseTransactionsCsv(file);
        const actual = rebuilt.get(year) ?? [];

        if (actual.length !== expected.length) {
            throw new Error(`${year}: ${expected.length} rows in the CSV, ${actual.length} in the database`);
        }

        for (const [
            index,
            row,
        ] of expected.entries()) {
            const column = CSV_COLUMNS.find((name) => actual[index]![name] !== row[name]);

            if (column !== undefined) {
                throw new Error(`${year}: row ${index + 1} differs in ${column}`);
            }

            allRows.push(row);
        }

        rebuilt.delete(year);
        const rebuiltText = stringify(actual, {
            header: true,
            columns: [...CSV_COLUMNS],
        });

        return {
            year,
            rows: actual.length,
            sameBytes: rebuiltText === text,
        };
    });

    if (rebuilt.size > 0) {
        throw new Error('The database has transactions of a year without a CSV');
    }

    verifyTotals(db, allRows);
    db.close();

    return years;
}
