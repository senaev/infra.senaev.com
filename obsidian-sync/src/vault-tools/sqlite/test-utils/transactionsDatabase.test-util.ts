import { DatabaseSync } from 'node:sqlite';

import type { SerializableDatabase } from '../SerializableDatabase';

const SCHEMA = `
CREATE TABLE transactions (
    id INTEGER PRIMARY KEY,
    occurred TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    category TEXT NOT NULL CHECK (category <> '')
) STRICT;`;

/** The image of a database with the `transactions` table, after running `sql` on it. */
export function transactionsDatabase(sql: string): Uint8Array {
    const db = new DatabaseSync(':memory:') as SerializableDatabase;

    db.exec(SCHEMA + sql);
    const bytes = db.serialize();

    db.close();

    return bytes;
}
