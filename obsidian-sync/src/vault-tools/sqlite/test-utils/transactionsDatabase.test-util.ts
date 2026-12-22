import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
CREATE TABLE transactions (
    id INTEGER PRIMARY KEY,
    occurred TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    category TEXT NOT NULL CHECK (category <> '')
) STRICT;`;

/** Node 24.22 has `serialize()` and `deserialize()`, but @types/node does not declare them yet. */
export type SerializableDatabase = DatabaseSync & {
    serialize: () => Uint8Array;
    deserialize: (bytes: Uint8Array) => void;
};

/** The image of a database with the `transactions` table, after running `sql` on it. */
export function transactionsDatabase(sql: string): Uint8Array {
    const db = new DatabaseSync(':memory:') as SerializableDatabase;

    db.exec(SCHEMA + sql);
    const bytes = db.serialize();

    db.close();

    return bytes;
}
