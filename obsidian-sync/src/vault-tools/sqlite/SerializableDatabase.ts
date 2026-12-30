import type { DatabaseSync } from 'node:sqlite';

/** Node 24.22 has `serialize()` and `deserialize()`, but @types/node does not declare them yet. */
export type SerializableDatabase = DatabaseSync & {
    serialize: () => Uint8Array;
    deserialize: (bytes: Uint8Array) => void;
};
