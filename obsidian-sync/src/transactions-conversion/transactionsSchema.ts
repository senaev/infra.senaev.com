import { fromEntries } from 'senaev-utils/src/utils/Object/fromEntries/fromEntries';

/** The columns of the yearly transaction CSVs, in their order. */
export const CSV_COLUMNS = [
    'transaction_datetime',
    'value_datetime',
    'description',
    'amount',
    'balance',
    'currency',
    'source_excel_row',
    'agent_comment',
    'transaction_type',
    'category',
    'account_id',
    'card_last4',
    'import_id',
    'occurred_datetime',
    'original_amount',
    'original_currency',
    'source_page',
    'source_record',
] as const;

export type CsvColumn = typeof CSV_COLUMNS[number];
export type CsvRow = Record<CsvColumn, string>;

export function createCsvRow(getCell: (column: CsvColumn, index: number) => string): CsvRow {
    const cells = CSV_COLUMNS.map((column, index): [CsvColumn, string] => [
        column,
        getCell(column, index),
    ]);

    return fromEntries(cells);
}

/**
 * A blank CSV cell is NULL. Amounts are whole cents. AUTOINCREMENT never reuses the id of a deleted
 * transaction, because comments in other files refer to it.
 */
export const TRANSACTIONS_SCHEMA = `
CREATE TABLE accounts (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE CHECK (name <> '')) STRICT;
CREATE TABLE categories (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE CHECK (name <> '')) STRICT;
CREATE TABLE imports (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE CHECK (name <> '')) STRICT;

CREATE TABLE transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    transaction_datetime TEXT NOT NULL CHECK (date(transaction_datetime) IS NOT NULL),
    value_datetime TEXT CHECK (value_datetime IS NULL OR date(value_datetime) IS NOT NULL),
    occurred_datetime TEXT CHECK (occurred_datetime IS NULL OR date(occurred_datetime) IS NOT NULL),
    description TEXT CHECK (description <> ''),
    amount_cents INTEGER NOT NULL,
    currency TEXT NOT NULL CHECK (currency <> ''),
    balance_cents INTEGER,
    original_amount_cents INTEGER,
    original_currency TEXT CHECK (original_currency <> ''),
    transaction_type TEXT NOT NULL CHECK (transaction_type <> ''),
    category INTEGER NOT NULL REFERENCES categories (id),
    account INTEGER NOT NULL REFERENCES accounts (id),
    card_last4 TEXT CHECK (card_last4 <> ''),
    import INTEGER NOT NULL REFERENCES imports (id),
    source_excel_row INTEGER CHECK (source_excel_row > 0),
    source_page INTEGER CHECK (source_page > 0),
    source_record INTEGER CHECK (source_record > 0),
    CHECK ((original_amount_cents IS NULL) = (original_currency IS NULL))
) STRICT;

-- One source row is imported once. ifnull, because UNIQUE treats two NULLs as different values.
CREATE UNIQUE INDEX transactions_source ON transactions (
    import, ifnull(source_excel_row, 0), ifnull(source_page, 0), ifnull(source_record, 0)
);

CREATE VIEW transactions_view AS
SELECT
    t.id,
    coalesce(t.occurred_datetime, t.value_datetime, t.transaction_datetime) AS reporting_datetime,
    t.transaction_datetime,
    t.value_datetime,
    t.occurred_datetime,
    t.description,
    t.amount_cents,
    t.currency,
    t.balance_cents,
    t.original_amount_cents,
    t.original_currency,
    t.transaction_type,
    categories.name AS category,
    accounts.name AS account_id,
    t.card_last4,
    imports.name AS import_id,
    t.source_excel_row,
    t.source_page,
    t.source_record
FROM transactions AS t
LEFT JOIN categories ON categories.id = t.category
LEFT JOIN accounts ON accounts.id = t.account
LEFT JOIN imports ON imports.id = t.import;

PRAGMA user_version = 1;`;

/** `transaction_id` is the id of a transaction in transactions.sqlite. */
export const COMMENTS_SCHEMA = `
CREATE TABLE comments (
    transaction_id INTEGER PRIMARY KEY,
    comment TEXT NOT NULL CHECK (comment <> '')
) STRICT;

PRAGMA user_version = 1;`;
