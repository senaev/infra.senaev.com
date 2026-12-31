import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

import type {
    SyncChange, SyncChanges, SyncEntry, SyncFile, SyncLastHandledChange, SyncVersion,
} from 'senaev-utils/src/obsidianSync/SyncApi';
import type { Bytes } from 'senaev-utils/src/types/Bytes/Bytes';
import type { AbsolutePath } from 'senaev-utils/src/types/Path/AbsolutePath';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';
import type { Sha256Hash } from 'senaev-utils/src/utils/crypto/sha256/Sha256Hash';

export type ServerDiskEntry = (SyncFile & { size: Bytes }) | { type: 'folder' };

export type ServerIndexEntry = ServerDiskEntry | { type: 'deleted' };

export type ServerIndexRow = {
    path: RelativePath;
    version: SyncVersion;
    entry: ServerIndexEntry;
};

type DatabaseRow = {
    path: string;
    version: number;
    entry: string;
};

const SCHEMA = `
    CREATE TABLE IF NOT EXISTS state (
        state_id TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS paths (
        path TEXT PRIMARY KEY,
        version INTEGER NOT NULL UNIQUE,
        entry TEXT NOT NULL
    ) STRICT, WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS paths_by_hash ON paths (entry ->> '$.hash');
`;

function parseRow({
    path, version, entry,
}: DatabaseRow): ServerIndexRow {
    return {
        path,
        version,
        entry: JSON.parse(entry) as ServerIndexEntry,
    };
}

function toSyncEntry(entry: ServerIndexEntry): SyncEntry {
    if (entry.type !== 'file') {
        return entry;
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
    private readonly changeListeners = new Set<VoidFunction>();

    public constructor(databasePath: AbsolutePath | ':memory:') {
        this.database = new DatabaseSync(databasePath);
        this.database.exec(SCHEMA);

        const isNewDatabase = this.database.prepare('SELECT state_id FROM state').get() === undefined;

        if (isNewDatabase) {
            const stateId = randomUUID();

            this.database.prepare('INSERT INTO state (state_id) VALUES (?)').run(stateId);
        }
    }

    public getLastChange(): SyncLastHandledChange {
        const { state_id: stateId } = this.database.prepare('SELECT state_id FROM state').get() as { state_id: string };
        // It never goes down in one state, because only a loss removes rows.
        const { version } = this.database
            .prepare('SELECT COALESCE(MAX(version), 0) AS version FROM paths')
            .get() as { version: number };

        return {
            stateId,
            version,
        };
    }

    public getRow(path: RelativePath): ServerIndexRow | undefined {
        const row = this.database.prepare('SELECT * FROM paths WHERE path = ?').get(path) as DatabaseRow | undefined;

        return row && parseRow(row);
    }

    /** Any of them when several files have the same contents. */
    public getFileRowByHash(hash: Sha256Hash): ServerIndexRow | undefined {
        const row = this.database
            .prepare('SELECT * FROM paths WHERE entry ->> \'$.hash\' = ? LIMIT 1')
            .get(hash) as DatabaseRow | undefined;

        return row && parseRow(row);
    }

    /** At any depth, without what is deleted. */
    public hasSomethingInFolder(folder: RelativePath): boolean {
        const row = this.database
            .prepare('SELECT 1 FROM paths WHERE instr(path, ?) = 1 AND entry ->> \'$.type\' <> \'deleted\' LIMIT 1')
            .get(`${folder}/`);

        return row !== undefined;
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
            .prepare('SELECT * FROM paths WHERE version > ? ORDER BY version')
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
        const { version: lastVersion } = this.getLastChange();
        const saveRow = this.database.prepare('INSERT OR REPLACE INTO paths (path, version, entry) VALUES (?, ?, ?)');

        this.runInTransaction(() => {
            changes.forEach(({ path, entry }, index) => {
                const entryJson = JSON.stringify(entry);

                saveRow.run(path, lastVersion + index + 1, entryJson);
            });
        });

        if (changes.length > 0) {
            this.notifyListeners();
        }
    }

    /**
     * For files that disappeared from the disk without a deletion. It also takes a new state ID, so every device
     * compares all paths and sends the files that the server has lost.
     */
    public forgetLostPaths(paths: readonly RelativePath[]): void {
        const forgetPath = this.database.prepare('DELETE FROM paths WHERE path = ?');
        const saveStateId = this.database.prepare('UPDATE state SET state_id = ?');
        const stateId = randomUUID();

        this.runInTransaction(() => {
            paths.forEach((path) => forgetPath.run(path));
            saveStateId.run(stateId);
        });
        this.notifyListeners();
    }

    /** Calls `listener` when `getLastChange` has a new value. */
    public onChange(listener: VoidFunction): VoidFunction {
        this.changeListeners.add(listener);

        return () => {
            this.changeListeners.delete(listener);
        };
    }

    public close(): void {
        this.database.close();
    }

    private notifyListeners(): void {
        this.changeListeners.forEach((listener) => listener());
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
