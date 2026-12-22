import { DatabaseSync } from 'node:sqlite';

import { isIntegerInString } from 'senaev-utils/src/types/Number/IntegerInString';

import type { SerializableDatabase } from '../vault-tools/sqlite/SerializableDatabase';

import { parseTransactionsCsv, type YearCsv } from './parseTransactionsCsv';
import { COMMENTS_SCHEMA, TRANSACTIONS_SCHEMA } from './transactionsSchema';

/** Comments of this year and earlier go to one file, later ones to another: Sync allows 5 MB per file. */
const LAST_YEAR_OF_OLD_COMMENTS = '2021';

export type TransactionDatabases = {
    transactions: Uint8Array;
    oldComments: Uint8Array;
    newComments: Uint8Array;
};

function createDatabase(schema: string) {
    const db = new DatabaseSync(':memory:') as SerializableDatabase;

    db.exec(schema);
    db.exec('BEGIN');

    return db;
}

function finishDatabase(db: SerializableDatabase) {
    db.exec('COMMIT');
    db.exec('VACUUM');
    const bytes = db.serialize();

    db.close();

    return bytes;
}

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
 * Builds the databases from the yearly CSVs. A CSV lists the newest transaction first, so ids are
 * given from its last row to its first: a higher id is a later row, also within one day.
 */
export function convertTransactions(files: YearCsv[]): TransactionDatabases {
    const db = createDatabase(TRANSACTIONS_SCHEMA);
    const oldComments = createDatabase(COMMENTS_SCHEMA);
    const newComments = createDatabase(COMMENTS_SCHEMA);
    const insertOldComment = oldComments.prepare('INSERT INTO comments VALUES (?, ?)');
    const insertNewComment = newComments.prepare('INSERT INTO comments VALUES (?, ?)');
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
    card_last4, import, source_excel_row, source_page, source_record
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const oldestFirst = files.toSorted((a, b) => Number(a.year) - Number(b.year));

    for (const file of oldestFirst) {
        const insertComment = file.year <= LAST_YEAR_OF_OLD_COMMENTS ? insertOldComment : insertNewComment;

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
            ];
            const { lastInsertRowid } = insert.run(...values);

            if (row.agent_comment !== '') {
                insertComment.run(lastInsertRowid, row.agent_comment);
            }
        }
    }

    return {
        transactions: finishDatabase(db),
        oldComments: finishDatabase(oldComments),
        newComments: finishDatabase(newComments),
    };
}
