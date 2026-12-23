import { DatabaseSync } from 'node:sqlite';

import { isIntegerInString } from 'senaev-utils/src/types/Number/IntegerInString';

import type { SerializableDatabase } from '../vault-tools/sqlite/SerializableDatabase';

import { parseTransactionsCsv, type YearCsv } from './parseTransactionsCsv';
import { TRANSACTIONS_SCHEMA } from './transactionsSchema';

function toCents(amount: string) {
    if (amount === '') {
        return null;
    }

    if (!/^-?\d+\.\d\d$/.test(amount)) {
        throw new Error('An amount does not have exactly 2 decimals');
    }

    const digits = amount.replace('.', '');

    return Number(digits);
}

function toInteger(value: string) {
    if (value === '') {
        return null;
    }

    if (!isIntegerInString(value)) {
        throw new Error('A source row, page or record is not a plain integer');
    }

    return Number(value);
}

function toText(value: string) {
    return value === '' ? null : value;
}

/**
 * Builds the database from the yearly CSVs. A CSV lists the newest transaction first, so ids are
 * given from its last row to its first: a higher id is a later row, also within one day.
 */
export function convertTransactions(files: YearCsv[]): Uint8Array {
    const db = new DatabaseSync(':memory:') as SerializableDatabase;

    db.exec(TRANSACTIONS_SCHEMA);
    db.exec('BEGIN');
    const lookup = (table: string) => {
        const insert = db.prepare(`INSERT INTO ${table} (name) VALUES (?) ON CONFLICT DO NOTHING`);
        const select = db.prepare(`SELECT id FROM ${table} WHERE name = ?`);

        return (name: string) => {
            insert.run(name);

            return select.get(name)!.id as number;
        };
    };
    const categoryId = lookup('categories');
    const accountId = lookup('accounts');
    const importId = lookup('imports');
    const insert = db.prepare(`
INSERT INTO transactions (
    transaction_datetime, value_datetime, occurred_datetime, description, amount_cents, currency,
    balance_cents, original_amount_cents, original_currency, transaction_type, category, account,
    card_last4, import, source_excel_row, source_page, source_record, agent_comment
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const oldestFirst = files.toSorted((a, b) => Number(a.year) - Number(b.year));

    for (const file of oldestFirst) {
        for (const row of parseTransactionsCsv(file).toReversed()) {
            const values = [
                row.transaction_datetime,
                toText(row.value_datetime),
                toText(row.occurred_datetime),
                toText(row.description),
                toCents(row.amount),
                row.currency,
                toCents(row.balance),
                toCents(row.original_amount),
                toText(row.original_currency),
                row.transaction_type,
                categoryId(row.category),
                accountId(row.account_id),
                toText(row.card_last4),
                importId(row.import_id),
                toInteger(row.source_excel_row),
                toInteger(row.source_page),
                toInteger(row.source_record),
                toText(row.agent_comment),
            ];

            insert.run(...values);
        }
    }

    db.exec('COMMIT');
    db.exec('VACUUM');
    const image = db.serialize();

    db.close();

    return image;
}
