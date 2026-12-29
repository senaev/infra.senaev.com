import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

import type {
    SyncChange, SyncChanges, SyncEntry, SyncFile, SyncLastHandledChange, SyncVersion,
} from 'senaev-utils/src/obsidianSync/SyncApi';
import type { Bytes } from 'senaev-utils/src/types/Bytes/Bytes';
import type { AbsolutePath } from 'senaev-utils/src/types/Path/AbsolutePath';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';
import type { Sha256Hash } from 'senaev-utils/src/utils/crypto/sha256/Sha256Hash';

export type ServerIndexEntry =
    | (SyncFile & { size: Bytes })
    | { type: 'folder' }
    /** `deletedHash` is `null` for a folder. It tells an unfinished deletion from a new file at the same path. */
    | { type: 'deleted'; deletedHash: Sha256Hash | null };

export type ServerIndexRow = {
    path: RelativePath;
    version: SyncVersion;
    entry: ServerIndexEntry;
    /** It disappeared from the disk without a deletion. The devices do not see the row, so they send the file again. */
    isLost: boolean;
};

type DatabaseRow = {
    path: string;
    version: number;
    entry: string;
    is_lost: 0 | 1;
};

const SCHEMA = `
    CREATE TABLE IF NOT EXISTS state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        state_id TEXT NOT NULL,
        last_version INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS paths (
        path TEXT PRIMARY KEY,
        version INTEGER NOT NULL UNIQUE,
        entry TEXT NOT NULL,
        is_lost INTEGER NOT NULL
    ) STRICT, WITHOUT ROWID;
`;

function parseRow({
    path, version, entry, is_lost: isLost,
}: DatabaseRow): ServerIndexRow {
    return {
        path,
        version,
        entry: JSON.parse(entry) as ServerIndexEntry,
        isLost: isLost === 1,
    };
}

function toSyncEntry(entry: ServerIndexEntry): SyncEntry {
    if (entry.type !== 'file') {
        return { type: entry.type };
    }

    const {
        type, hash, createdAt, modifiedAt,
    } = entry;

    return {
        type,
        hash,
        createdAt,
        modifiedAt,
    };
}

function toSyncChange({
    path, version, entry,
}: ServerIndexRow): SyncChange {
    return {
        path,
        version,
        entry: toSyncEntry(entry),
    };
}

/**
 * What the server knows about each path of the vault: the last change of it, also after a deletion, and no contents.
 * See `senaev-utils/src/obsidianSync/README.md`.
 */
export class ServerIndex {
    private readonly database: DatabaseSync;

    public constructor(databasePath: AbsolutePath | ':memory:') {
        this.database = new DatabaseSync(databasePath);
        this.database.exec(SCHEMA);
        const stateId = randomUUID();

        this.database
            .prepare('INSERT INTO state (id, state_id, last_version) VALUES (1, ?, 0) ON CONFLICT DO NOTHING')
            .run(stateId);
    }

    public getLastChange(): SyncLastHandledChange {
        const { state_id: stateId, last_version: version } = this.database
            .prepare('SELECT state_id, last_version FROM state')
            .get() as { state_id: string; last_version: number };

        return {
            stateId,
            version,
        };
    }

    public getRow(path: RelativePath): ServerIndexRow | undefined {
        const row = this.database.prepare('SELECT * FROM paths WHERE path = ?').get(path) as DatabaseRow | undefined;

        return row && parseRow(row);
    }

    public getAllRows(): ServerIndexRow[] {
        const rows = this.database.prepare('SELECT * FROM paths ORDER BY path').all() as DatabaseRow[];

        return rows.map(parseRow);
    }

    /** What a device must handle after its last handled change, or every path when it knows another state. */
    public getChanges(after: SyncLastHandledChange | null): SyncChanges {
        const lastChange = this.getLastChange();
        const since = after?.stateId === lastChange.stateId ? after.version : 0;
        const rows = this.database
            .prepare('SELECT * FROM paths WHERE version > ? AND is_lost = 0 ORDER BY version')
            .all(since) as DatabaseRow[];

        return {
            lastChange,
            changes: rows.map((row) => {
                const parsedRow = parseRow(row);

                return toSyncChange(parsedRow);
            }),
        };
    }

    /** Gives the next version to each change, in the given order. Saves all of them or none. */
    public saveChanges(changes: readonly { path: RelativePath; entry: ServerIndexEntry }[]): void {
        const takeVersion = this.database.prepare('UPDATE state SET last_version = last_version + 1 RETURNING last_version');
        const saveRow = this.database.prepare('INSERT OR REPLACE INTO paths (path, version, entry, is_lost) VALUES (?, ?, ?, 0)');

        this.runInTransaction(() => {
            for (const { path, entry } of changes) {
                const { last_version: version } = takeVersion.get() as { last_version: number };
                const entryJson = JSON.stringify(entry);

                saveRow.run(path, version, entryJson);
            }
        });
    }

    /** Also takes a new state ID, so every device compares all paths and sends what the server has lost. */
    public markAsLost(paths: readonly RelativePath[]): void {
        const markPath = this.database.prepare('UPDATE paths SET is_lost = 1 WHERE path = ?');
        const saveStateId = this.database.prepare('UPDATE state SET state_id = ?');
        const stateId = randomUUID();

        this.runInTransaction(() => {
            paths.forEach((path) => markPath.run(path));
            saveStateId.run(stateId);
        });
    }

    public close(): void {
        this.database.close();
    }

    private runInTransaction(run: () => void): void {
        this.database.exec('BEGIN IMMEDIATE');

        try {
            run();
            this.database.exec('COMMIT');
        } catch (error) {
            this.database.exec('ROLLBACK');
            throw error;
        }
    }
}
